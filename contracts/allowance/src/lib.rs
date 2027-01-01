//! An allowance for an agent: its owner puts USDC in and names the agent's key, and that key can
//! only write cheques and open tabs, within limits the owner chose. A stolen key can't go past them. It
//! writes one cheque or opens one tab an hour alone; for more it sends a list, and nothing happens
//! until the owner approves it.
//!
//! No admin, no pause, no upgrade. Money leaves only as a cheque, into a tab or back to the owner. Rules and
//! errors follow the Allowance section of `spec/postdated.md`.
#![no_std]

use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    token::TokenClient,
    vec, Address, BytesN, Env, IntoVal, String, Symbol, Vec,
};

#[cfg(test)]
mod test;

const USDC: i128 = 10_000_000;
/// The most an owner can allow per cheque: the largest the Cash now pool buys.
pub const MAX_PER_CHEQUE: i128 = 10_000 * USDC;
/// The most an owner can allow in any 24 hours.
pub const MAX_PER_DAY: i128 = 50_000 * USDC;
/// The most one allowance can hold.
pub const MAX_BALANCE: i128 = 50_000 * USDC;
/// The most cheques in any 24 hours.
pub const MAX_CHEQUES_A_DAY: u32 = 20;
/// The most tabs open at once, so closing an allowance can leave all of them in one call.
pub const MAX_TABS: u32 = 5;
/// The longest an allowance can run.
pub const MAX_DAYS: u64 = 90;
/// In bytes: 64 characters of up to 4 bytes each.
pub const MAX_MEMO: u32 = 256;
/// Real seconds, not the demo clock: these limits guard a key, and a stolen key works in real time.
const DAY: u64 = 86_400;
/// The agent writes one cheque or opens one tab in this long without its owner.
pub const ALONE: u64 = 3_600;
/// How long a request waits for the owner.
pub const REQUEST_LIFE: u64 = 7 * DAY;

const BUMP_THRESHOLD: u32 = 30 * 17_280;

/// One cheque or tab counted against the 24-hour limit.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Spend {
    pub at: u64,
    pub amount: i128,
    pub to: Address,
}

/// One cheque or tab the agent asks for.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payment {
    pub to: Address,
    pub amount: i128,
    /// Seconds from the owner's yes to the due date, so a late yes doesn't make it stale.
    /// A tab has no due date, so its term isn't used.
    pub term: u64,
    pub memo: String,
    /// Set for a tab: the key that signs its running totals. Not set for a cheque.
    pub tab: Option<BytesN<32>>,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Answer {
    Waiting = 0,
    Approved = 1,
    Declined = 2,
}

/// The last list an agent asked its owner to approve. It never changes under the same `id`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Request {
    pub id: u64,
    pub at: u64,
    pub payments: Vec<Payment>,
    pub total: i128,
    pub answer: Answer,
    /// Written on the owner's yes, in the list's order: each cheque's number, or the tab's.
    pub written: Vec<u64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Allowance {
    pub owner: Address,
    pub agent: Address,
    pub per_cheque: i128,
    pub per_day: i128,
    /// The agent can write until this moment, in seconds.
    pub expires: u64,
    /// USDC still here for the agent to write cheques with.
    pub balance: i128,
    pub closed: bool,
    /// The last 24 hours' cheques and tabs, as of the last write.
    pub recent: Vec<Spend>,
    /// Tabs whose rest hasn't come back yet.
    pub tabs: Vec<u64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Limits {
    pub max_per_cheque: i128,
    pub max_per_day: i128,
    pub max_balance: i128,
    pub max_cheques_a_day: u32,
    pub max_tabs: u32,
    pub max_days: u64,
    pub max_memo: u32,
    pub alone: u64,
    pub request_life: u64,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum AllowanceError {
    NotFound = 1,
    InvalidAmount = 2,
    InvalidLimit = 3,
    InvalidExpiry = 4,
    InvalidAgent = 5,
    BalanceTooLarge = 6,
    Closed = 7,
    Expired = 8,
    OverChequeLimit = 9,
    OverDayLimit = 10,
    TooManyCheques = 11,
    NotEnoughLeft = 12,
    MemoTooLong = 13,
    InvalidRecipient = 14,
    DueTooSoon = 15,
    DueTooFar = 16,
    WriteFailed = 17,
    NotReturned = 18,
    NeedsApproval = 19,
    NoPayments = 20,
    NoRequest = 21,
    RequestExpired = 22,
    TotalMismatch = 23,
    TooManyTabs = 24,
    TabFailed = 25,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Opened {
    #[topic]
    pub id: u64,
    pub owner: Address,
    pub agent: Address,
    pub per_cheque: i128,
    pub per_day: i128,
    pub expires: u64,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ToppedUp {
    #[topic]
    pub id: u64,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentWrote {
    #[topic]
    pub id: u64,
    pub cheque: u64,
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TabOpened {
    #[topic]
    pub id: u64,
    pub tab: u64,
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TabEnded {
    #[topic]
    pub id: u64,
    pub tab: u64,
    /// What the service earned in all.
    pub paid: i128,
    pub returned: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Requested {
    #[topic]
    pub id: u64,
    pub request: u64,
    pub count: u32,
    pub total: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Approved {
    #[topic]
    pub id: u64,
    pub request: u64,
    pub count: u32,
    pub total: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Declined {
    #[topic]
    pub id: u64,
    pub request: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Closed {
    #[topic]
    pub id: u64,
    pub returned: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Reclaimed {
    #[topic]
    pub cheque: u64,
    pub owner: Address,
    pub amount: i128,
}

/// The cheque contract's own errors that a cheque can cause.
#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
enum Refusal {
    InvalidAmount = 1,
    DueTooSoon = 2,
    DueTooFar = 3,
    InvalidRecipient = 9,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Status {
    Open = 0,
    Settled = 1,
    Released = 2,
}

/// A cheque, as the cheque contract returns it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Cheque {
    pub id: u64,
    pub payer: Address,
    pub holder: Address,
    pub amount: i128,
    pub due: u64,
    pub status: Status,
    pub memo: String,
}

#[allow(dead_code)]
#[contractclient(name = "ChequeClient")]
trait ChequeApi {
    fn asset(env: Env) -> Address;
    fn get(env: Env, id: u64) -> Cheque;
    fn write(
        env: Env,
        payer: Address,
        to: Address,
        amount: i128,
        due: u64,
        memo: String,
    ) -> Result<u64, Refusal>;
}

/// The tab contract's own errors that opening one can cause.
#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
enum TabRefusal {
    InvalidRecipient = 3,
}

/// A tab, as the tab contract returns it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Tab {
    pub id: u64,
    pub payer: Address,
    pub key: BytesN<32>,
    pub to: Address,
    pub amount: i128,
    pub taken: i128,
    pub leaves: u64,
    pub closed: bool,
    pub memo: String,
}

/// A tab's running total and the agent's signature over it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Signed {
    pub total: i128,
    pub signature: BytesN<64>,
}

#[allow(dead_code)]
#[contractclient(name = "TabClient")]
trait TabApi {
    fn asset(env: Env) -> Address;
    fn get(env: Env, id: u64) -> Tab;
    fn open(
        env: Env,
        payer: Address,
        key: BytesN<32>,
        to: Address,
        amount: i128,
        memo: String,
    ) -> Result<u64, TabRefusal>;
    fn close(env: Env, id: u64, last: Option<Signed>) -> Result<i128, TabRefusal>;
    fn leave(env: Env, id: u64) -> Result<u64, TabRefusal>;
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Cheque,
    Tabs,
    Asset,
    NextId,
    Allowance(u64),
    /// Who gets a cheque's money if its holder returns it.
    OwnerOf(u64),
    NextRequest,
    /// An allowance's last request.
    Request(u64),
    /// The allowance a tab's rest goes back to.
    TabOf(u64),
}

#[contract]
pub struct Allowances;

#[contractimpl]
impl Allowances {
    /// `cheque`, `tabs` and their asset are fixed for life.
    pub fn __constructor(env: Env, cheque: Address, tabs: Address) {
        let s = env.storage().instance();
        let asset = ChequeClient::new(&env, &cheque).asset();
        assert!(asset == TabClient::new(&env, &tabs).asset());
        s.set(&Key::Asset, &asset);
        s.set(&Key::Cheque, &cheque);
        s.set(&Key::Tabs, &tabs);
        s.set(&Key::NextId, &1u64);
        s.set(&Key::NextRequest, &1u64);
        bump_instance(&env);
    }

    /// Puts `amount` in and lets `agent` write cheques with it until `expires`. Returns the new id.
    pub fn open(
        env: Env,
        owner: Address,
        agent: Address,
        per_cheque: i128,
        per_day: i128,
        expires: u64,
        amount: i128,
    ) -> Result<u64, AllowanceError> {
        owner.require_auth();
        bump_instance(&env);
        let me = env.current_contract_address();
        // The agent's key must not be the owner's, or a stolen one could also close and top up.
        if agent == owner || agent == me {
            return Err(AllowanceError::InvalidAgent);
        }
        if per_cheque <= 0
            || per_cheque > MAX_PER_CHEQUE
            || per_day < per_cheque
            || per_day > MAX_PER_DAY
        {
            return Err(AllowanceError::InvalidLimit);
        }
        let now = env.ledger().timestamp();
        if expires <= now || expires > now + MAX_DAYS * DAY {
            return Err(AllowanceError::InvalidExpiry);
        }
        check_deposit(0, amount)?;

        let s = env.storage().instance();
        let id: u64 = s.get(&Key::NextId).unwrap();
        s.set(&Key::NextId, &(id + 1));
        save(
            &env,
            id,
            &Allowance {
                owner: owner.clone(),
                agent: agent.clone(),
                per_cheque,
                per_day,
                expires,
                balance: amount,
                closed: false,
                recent: Vec::new(&env),
                tabs: Vec::new(&env),
            },
        );
        Opened {
            id,
            owner: owner.clone(),
            agent,
            per_cheque,
            per_day,
            expires,
            amount,
        }
        .publish(&env);
        asset(&env).transfer(&owner, &me, &amount);
        Ok(id)
    }

    /// The owner adds money. The limits and the end date stay as they were.
    pub fn top_up(env: Env, id: u64, amount: i128) -> Result<(), AllowanceError> {
        bump_instance(&env);
        let mut a = load(&env, id)?;
        a.owner.require_auth();
        if a.closed {
            return Err(AllowanceError::Closed);
        }
        if env.ledger().timestamp() >= a.expires {
            return Err(AllowanceError::Expired);
        }
        check_deposit(a.balance, amount)?;
        a.balance += amount;
        save(&env, id, &a);
        ToppedUp { id, amount }.publish(&env);
        asset(&env).transfer(&a.owner, env.current_contract_address(), &amount);
        Ok(())
    }

    /// The agent writes a cheque with the allowance's money, without its owner. One an hour, and one
    /// person never gets more than one cheque's limit in 24 hours this way; `request` is for the rest.
    pub fn write(
        env: Env,
        id: u64,
        to: Address,
        amount: i128,
        due: u64,
        memo: String,
    ) -> Result<u64, AllowanceError> {
        bump_instance(&env);
        let a = spend_alone(&env, id, &to, amount, &memo, 0)?;
        write_one(&env, id, &a.owner, to, amount, due, memo)
    }

    /// The agent locks `amount` for one service, which it then pays bit by bit with totals signed by
    /// `key`. It counts as a cheque for the whole amount, and what comes back doesn't undo that.
    pub fn open_tab(
        env: Env,
        id: u64,
        key: BytesN<32>,
        to: Address,
        amount: i128,
        memo: String,
    ) -> Result<u64, AllowanceError> {
        bump_instance(&env);
        let mut a = spend_alone(&env, id, &to, amount, &memo, 1)?;
        let tab = open_one(&env, id, key, to, amount, memo)?;
        a.tabs.push_back(tab);
        save(&env, id, &a);
        Ok(tab)
    }

    /// Ends a tab and puts the rest back in the allowance, or sends it to the owner if that is
    /// closed. The service ends it with its last signed total. After the waiting period, or if the tab
    /// is closed already, anyone can. Returns the rest.
    pub fn end_tab(env: Env, tab: u64, last: Option<Signed>) -> Result<i128, AllowanceError> {
        bump_instance(&env);
        let key = Key::TabOf(tab);
        let id: u64 = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(AllowanceError::NotFound)?;
        let tabs = TabClient::new(&env, &Self::tabs(env.clone()));
        let t = tabs.get(&tab);
        if !t.closed {
            if t.leaves == 0 || env.ledger().timestamp() < t.leaves {
                t.to.require_auth();
            }
            if !matches!(tabs.try_close(&tab, &last), Ok(Ok(_))) {
                return Err(AllowanceError::TabFailed);
            }
        }
        // Read again: closing it may have paid the service more.
        let paid = tabs.get(&tab).taken;
        let returned = t.amount - paid;
        env.storage().persistent().remove(&key);
        let mut a = load(&env, id)?;
        if let Some(i) = a.tabs.first_index_of(tab) {
            a.tabs.remove(i);
        }
        if !a.closed {
            a.balance += returned;
        }
        save(&env, id, &a);
        TabEnded {
            id,
            tab,
            paid,
            returned,
        }
        .publish(&env);
        if a.closed && returned != 0 {
            asset(&env).transfer(&env.current_contract_address(), &a.owner, &returned);
        }
        Ok(returned)
    }

    /// The agent or its owner wants a tab's rest back. The service can still collect until the
    /// returned moment; then `end_tab` works for anyone.
    pub fn leave_tab(env: Env, who: Address, tab: u64) -> Result<u64, AllowanceError> {
        who.require_auth();
        bump_instance(&env);
        let id: u64 = env
            .storage()
            .persistent()
            .get(&Key::TabOf(tab))
            .ok_or(AllowanceError::NotFound)?;
        let a = load(&env, id)?;
        if who != a.agent && who != a.owner {
            return Err(AllowanceError::NotFound);
        }
        match TabClient::new(&env, &Self::tabs(env.clone())).try_leave(&tab) {
            Ok(Ok(leaves)) => Ok(leaves),
            _ => Err(AllowanceError::TabFailed),
        }
    }

    /// The agent asks its owner to approve a list of cheques. Moves no money. Replaces a list that is
    /// still waiting. Returns the request's number.
    pub fn request(env: Env, id: u64, payments: Vec<Payment>) -> Result<u64, AllowanceError> {
        bump_instance(&env);
        let mut a = load(&env, id)?;
        a.agent.require_auth();
        let now = env.ledger().timestamp();
        a.recent = last_day(&env, &a.recent, now);
        let total = check_list(&env, &a, &payments, now)?;

        let s = env.storage().instance();
        let request: u64 = s.get(&Key::NextRequest).unwrap();
        s.set(&Key::NextRequest, &(request + 1));
        let count = payments.len();
        save_request(
            &env,
            id,
            &Request {
                id: request,
                at: now,
                payments,
                total,
                answer: Answer::Waiting,
                written: Vec::new(&env),
            },
        );
        Requested {
            id,
            request,
            count,
            total,
        }
        .publish(&env);
        Ok(request)
    }

    /// The owner says yes to exactly this request: every cheque in it is written and
    /// every tab opened, or none. All limits
    /// are checked again. `total` is what the owner agrees to lock, so their wallet shows it.
    pub fn approve(
        env: Env,
        id: u64,
        request: u64,
        total: i128,
    ) -> Result<Vec<u64>, AllowanceError> {
        bump_instance(&env);
        let mut a = load(&env, id)?;
        a.owner.require_auth();
        let mut r = waiting(&env, id, request)?;
        let now = env.ledger().timestamp();
        if now >= r.at + REQUEST_LIFE {
            return Err(AllowanceError::RequestExpired);
        }
        if total != r.total {
            return Err(AllowanceError::TotalMismatch);
        }
        a.recent = last_day(&env, &a.recent, now);
        check_list(&env, &a, &r.payments, now)?;

        a.balance -= total;
        for p in r.payments.iter() {
            a.recent.push_back(Spend {
                at: now,
                amount: p.amount,
                to: p.to,
            });
        }
        save(&env, id, &a);
        r.answer = Answer::Approved;
        save_request(&env, id, &r);
        for p in r.payments.iter() {
            r.written.push_back(match p.tab {
                Some(key) => {
                    let tab = open_one(&env, id, key, p.to, p.amount, p.memo)?;
                    a.tabs.push_back(tab);
                    tab
                }
                None => {
                    let due = now.saturating_add(p.term);
                    write_one(&env, id, &a.owner, p.to, p.amount, due, p.memo)?
                }
            });
        }
        save(&env, id, &a);
        save_request(&env, id, &r);
        Approved {
            id,
            request,
            count: r.payments.len(),
            total,
        }
        .publish(&env);
        Ok(r.written)
    }

    /// The owner says no. Nothing was locked, so nothing moves.
    pub fn decline(env: Env, id: u64, request: u64) -> Result<(), AllowanceError> {
        bump_instance(&env);
        let a = load(&env, id)?;
        a.owner.require_auth();
        let mut r = waiting(&env, id, request)?;
        r.answer = Answer::Declined;
        save_request(&env, id, &r);
        Declined { id, request }.publish(&env);
        Ok(())
    }

    /// The owner stops the agent for good and takes back what's left. Cheques already written stay
    /// written. Every open tab starts its waiting period, and its rest then goes to the owner. Works
    /// after the end date too.
    pub fn close(env: Env, id: u64) -> Result<i128, AllowanceError> {
        bump_instance(&env);
        let mut a = load(&env, id)?;
        a.owner.require_auth();
        if a.closed {
            return Err(AllowanceError::Closed);
        }
        let returned = a.balance;
        a.balance = 0;
        a.closed = true;
        save(&env, id, &a);
        if let Some(mut r) = Self::last_request(env.clone(), id) {
            if r.answer == Answer::Waiting {
                r.answer = Answer::Declined;
                save_request(&env, id, &r);
            }
        }
        let tabs = TabClient::new(&env, &Self::tabs(env.clone()));
        for tab in a.tabs.iter() {
            // One its service already closed has nothing to leave, and mustn't stop this.
            let _ = tabs.try_leave(&tab);
        }
        Closed { id, returned }.publish(&env);
        asset(&env).transfer(&env.current_contract_address(), &a.owner, &returned);
        Ok(returned)
    }

    /// Sends the owner the money of a cheque its holder returned, once. Anyone may call it. It never
    /// goes back to the agent.
    pub fn reclaim(env: Env, cheque: u64) -> Result<i128, AllowanceError> {
        bump_instance(&env);
        let key = Key::OwnerOf(cheque);
        let owner: Address = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(AllowanceError::NotFound)?;
        let c = ChequeClient::new(&env, &Self::cheque(env.clone())).get(&cheque);
        if c.status != Status::Released {
            return Err(AllowanceError::NotReturned);
        }
        env.storage().persistent().remove(&key);
        Reclaimed {
            cheque,
            owner: owner.clone(),
            amount: c.amount,
        }
        .publish(&env);
        asset(&env).transfer(&env.current_contract_address(), &owner, &c.amount);
        Ok(c.amount)
    }

    pub fn get(env: Env, id: u64) -> Result<Allowance, AllowanceError> {
        load(&env, id)
    }

    /// The last list the agent asked for, answered or not.
    pub fn last_request(env: Env, id: u64) -> Option<Request> {
        env.storage().persistent().get(&Key::Request(id))
    }

    /// The largest cheque the limits leave room for right now, alone or with the owner's yes. 0 once
    /// closed or over.
    pub fn available(env: Env, id: u64) -> Result<i128, AllowanceError> {
        let a = load(&env, id)?;
        let now = env.ledger().timestamp();
        let recent = last_day(&env, &a.recent, now);
        if a.closed || now >= a.expires || recent.len() >= MAX_CHEQUES_A_DAY {
            return Ok(0);
        }
        Ok(a.per_cheque.min(a.per_day - spent(&recent)).min(a.balance))
    }

    pub fn limits(_env: Env) -> Limits {
        Limits {
            max_per_cheque: MAX_PER_CHEQUE,
            max_per_day: MAX_PER_DAY,
            max_balance: MAX_BALANCE,
            max_cheques_a_day: MAX_CHEQUES_A_DAY,
            max_tabs: MAX_TABS,
            max_days: MAX_DAYS,
            max_memo: MAX_MEMO,
            alone: ALONE,
            request_life: REQUEST_LIFE,
        }
    }

    pub fn cheque(env: Env) -> Address {
        env.storage().instance().get(&Key::Cheque).unwrap()
    }

    pub fn tabs(env: Env) -> Address {
        env.storage().instance().get(&Key::Tabs).unwrap()
    }
}

/// Every rule for a payment the agent makes without its owner. Takes the money off the books.
fn spend_alone(
    env: &Env,
    id: u64,
    to: &Address,
    amount: i128,
    memo: &String,
    tabs: u32,
) -> Result<Allowance, AllowanceError> {
    let mut a = load(env, id)?;
    a.agent.require_auth();
    let now = env.ledger().timestamp();
    check_open(&a, now)?;
    a.recent = last_day(env, &a.recent, now);
    check_payment(env, &a, to, amount, memo)?;
    check_room(&a, 1, amount)?;
    check_tabs(&a, tabs)?;
    let same: i128 = a
        .recent
        .iter()
        .filter(|s| s.to == *to)
        .map(|s| s.amount)
        .sum();
    if a.recent.iter().any(|s| s.at + ALONE > now) || same + amount > a.per_cheque {
        return Err(AllowanceError::NeedsApproval);
    }

    a.balance -= amount;
    a.recent.push_back(Spend {
        at: now,
        amount,
        to: to.clone(),
    });
    save(env, id, &a);
    Ok(a)
}

fn check_deposit(balance: i128, amount: i128) -> Result<(), AllowanceError> {
    if amount <= 0 {
        return Err(AllowanceError::InvalidAmount);
    }
    if amount > MAX_BALANCE - balance {
        return Err(AllowanceError::BalanceTooLarge);
    }
    Ok(())
}

fn check_open(a: &Allowance, now: u64) -> Result<(), AllowanceError> {
    if a.closed {
        return Err(AllowanceError::Closed);
    }
    if now >= a.expires {
        return Err(AllowanceError::Expired);
    }
    Ok(())
}

/// What each cheque must keep to by itself.
fn check_payment(
    env: &Env,
    a: &Allowance,
    to: &Address,
    amount: i128,
    memo: &String,
) -> Result<(), AllowanceError> {
    if amount <= 0 {
        return Err(AllowanceError::InvalidAmount);
    }
    if amount > a.per_cheque {
        return Err(AllowanceError::OverChequeLimit);
    }
    if memo.len() > MAX_MEMO {
        return Err(AllowanceError::MemoTooLong);
    }
    // This contract can't cash or return a cheque, so one made out to it would be stuck.
    if *to == env.current_contract_address() {
        return Err(AllowanceError::InvalidRecipient);
    }
    Ok(())
}

/// Whether `count` more cheques of `total` fit in the day and the balance. `recent` must be fresh.
fn check_room(a: &Allowance, count: u32, total: i128) -> Result<(), AllowanceError> {
    if count > MAX_CHEQUES_A_DAY - a.recent.len() {
        return Err(AllowanceError::TooManyCheques);
    }
    if total > a.per_day - spent(&a.recent) {
        return Err(AllowanceError::OverDayLimit);
    }
    if total > a.balance {
        return Err(AllowanceError::NotEnoughLeft);
    }
    Ok(())
}

fn check_tabs(a: &Allowance, more: u32) -> Result<(), AllowanceError> {
    if a.tabs.len() + more > MAX_TABS {
        return Err(AllowanceError::TooManyTabs);
    }
    Ok(())
}

/// Every limit, for a whole list. Returns its total.
fn check_list(
    env: &Env,
    a: &Allowance,
    payments: &Vec<Payment>,
    now: u64,
) -> Result<i128, AllowanceError> {
    check_open(a, now)?;
    if payments.is_empty() {
        return Err(AllowanceError::NoPayments);
    }
    // Before reading the list, so its length is bounded.
    check_room(a, payments.len(), 0)?;
    // At most 20 amounts of at most MAX_PER_CHEQUE each, so the sum can't overflow.
    let mut total = 0;
    let mut tabs = 0;
    for p in payments.iter() {
        check_payment(env, a, &p.to, p.amount, &p.memo)?;
        total += p.amount;
        tabs += p.tab.is_some() as u32;
    }
    check_room(a, payments.len(), total)?;
    check_tabs(a, tabs)?;
    Ok(total)
}

/// Writes one cheque with this contract as the payer. The books must already be saved.
fn write_one(
    env: &Env,
    id: u64,
    owner: &Address,
    to: Address,
    amount: i128,
    due: u64,
    memo: String,
) -> Result<u64, AllowanceError> {
    let me = env.current_contract_address();
    let cheques = Allowances::cheque(env.clone());
    sign_transfer(env, &cheques, amount);
    let cheque = match ChequeClient::new(env, &cheques).try_write(&me, &to, &amount, &due, &memo) {
        Ok(Ok(cheque)) => cheque,
        Err(Ok(e)) => return Err(e.into()),
        _ => return Err(AllowanceError::WriteFailed),
    };
    let owner_of = Key::OwnerOf(cheque);
    env.storage().persistent().set(&owner_of, owner);
    bump(env, &owner_of);
    AgentWrote {
        id,
        cheque,
        to,
        amount,
    }
    .publish(env);
    Ok(cheque)
}

/// Opens one tab with this contract as the payer. The money must already be off the books.
fn open_one(
    env: &Env,
    id: u64,
    key: BytesN<32>,
    to: Address,
    amount: i128,
    memo: String,
) -> Result<u64, AllowanceError> {
    let tabs = Allowances::tabs(env.clone());
    sign_transfer(env, &tabs, amount);
    let me = env.current_contract_address();
    let tab = match TabClient::new(env, &tabs).try_open(&me, &key, &to, &amount, &memo) {
        Ok(Ok(tab)) => tab,
        Err(Ok(TabRefusal::InvalidRecipient)) => return Err(AllowanceError::InvalidRecipient),
        _ => return Err(AllowanceError::TabFailed),
    };
    let tab_of = Key::TabOf(tab);
    env.storage().persistent().set(&tab_of, &id);
    bump(env, &tab_of);
    TabOpened {
        id,
        tab,
        to,
        amount,
    }
    .publish(env);
    Ok(tab)
}

/// The cheque and tab contracts take the money themselves, so this contract signs for that transfer.
fn sign_transfer(env: &Env, to: &Address, amount: i128) {
    env.authorize_as_current_contract(vec![
        env,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: asset(env).address,
                fn_name: Symbol::new(env, "transfer"),
                args: (env.current_contract_address(), to.clone(), amount).into_val(env),
            },
            sub_invocations: vec![env],
        }),
    ]);
}

/// This request, if the owner can still answer it.
fn waiting(env: &Env, id: u64, request: u64) -> Result<Request, AllowanceError> {
    Allowances::last_request(env.clone(), id)
        .filter(|r| r.id == request && r.answer == Answer::Waiting)
        .ok_or(AllowanceError::NoRequest)
}

fn save_request(env: &Env, id: u64, r: &Request) {
    let key = Key::Request(id);
    env.storage().persistent().set(&key, r);
    bump(env, &key);
}

/// The cheques from the 24 hours before `now`. A sliding window, so the limit can't be spent twice
/// around midnight.
fn last_day(env: &Env, recent: &Vec<Spend>, now: u64) -> Vec<Spend> {
    let mut kept = Vec::new(env);
    for s in recent.iter().filter(|s| s.at + DAY > now) {
        kept.push_back(s);
    }
    kept
}

fn spent(recent: &Vec<Spend>) -> i128 {
    recent.iter().map(|s| s.amount).sum()
}

fn asset(env: &Env) -> TokenClient<'_> {
    TokenClient::new(env, &env.storage().instance().get(&Key::Asset).unwrap())
}

fn load(env: &Env, id: u64) -> Result<Allowance, AllowanceError> {
    env.storage()
        .persistent()
        .get(&Key::Allowance(id))
        .ok_or(AllowanceError::NotFound)
}

fn save(env: &Env, id: u64, a: &Allowance) {
    let key = Key::Allowance(id);
    env.storage().persistent().set(&key, a);
    bump(env, &key);
}

/// Kept as long as the network allows: at least the 90 days an allowance can run.
fn bump(env: &Env, key: &Key) {
    let max = env.storage().max_ttl();
    env.storage().persistent().extend_ttl(key, max, max);
}

fn bump_instance(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage()
        .instance()
        .extend_ttl(BUMP_THRESHOLD.min(max), max);
}

impl From<Refusal> for AllowanceError {
    fn from(e: Refusal) -> Self {
        match e {
            Refusal::InvalidAmount => AllowanceError::InvalidAmount,
            Refusal::DueTooSoon => AllowanceError::DueTooSoon,
            Refusal::DueTooFar => AllowanceError::DueTooFar,
            Refusal::InvalidRecipient => AllowanceError::InvalidRecipient,
        }
    }
}
