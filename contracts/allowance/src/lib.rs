//! An allowance for an agent: its owner puts USDC in and names the agent's key, and that key can
//! only write cheques, within limits the owner chose. A stolen key can't go past them.
//!
//! No admin, no pause, no upgrade. Money leaves only as a cheque or back to the owner. Rules and
//! errors follow the Allowance section of `spec/postdated.md`.
#![no_std]

use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    token::TokenClient,
    vec, Address, Env, IntoVal, String, Symbol, Vec,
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
/// The longest an allowance can run.
pub const MAX_DAYS: u64 = 90;
/// In bytes: 64 characters of up to 4 bytes each.
pub const MAX_MEMO: u32 = 256;
/// Real seconds, not the demo clock: these limits guard a key, and a stolen key works in real time.
const DAY: u64 = 86_400;

const BUMP_THRESHOLD: u32 = 30 * 17_280;

/// One cheque counted against the 24-hour limit.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Spend {
    pub at: u64,
    pub amount: i128,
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
    /// The last 24 hours' cheques, as of the last write.
    pub recent: Vec<Spend>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Limits {
    pub max_per_cheque: i128,
    pub max_per_day: i128,
    pub max_balance: i128,
    pub max_cheques_a_day: u32,
    pub max_days: u64,
    pub max_memo: u32,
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

#[contracttype]
#[derive(Clone)]
enum Key {
    Cheque,
    Asset,
    NextId,
    Allowance(u64),
    /// Who gets a cheque's money if its holder returns it.
    OwnerOf(u64),
}

#[contract]
pub struct Allowances;

#[contractimpl]
impl Allowances {
    /// `cheque` and its asset are fixed for life.
    pub fn __constructor(env: Env, cheque: Address) {
        let s = env.storage().instance();
        s.set(&Key::Asset, &ChequeClient::new(&env, &cheque).asset());
        s.set(&Key::Cheque, &cheque);
        s.set(&Key::NextId, &1u64);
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

    /// The agent writes a cheque with the allowance's money. The only thing its key can do here.
    pub fn write(
        env: Env,
        id: u64,
        to: Address,
        amount: i128,
        due: u64,
        memo: String,
    ) -> Result<u64, AllowanceError> {
        bump_instance(&env);
        let mut a = load(&env, id)?;
        a.agent.require_auth();
        let now = env.ledger().timestamp();
        if a.closed {
            return Err(AllowanceError::Closed);
        }
        if now >= a.expires {
            return Err(AllowanceError::Expired);
        }
        if amount <= 0 {
            return Err(AllowanceError::InvalidAmount);
        }
        if amount > a.per_cheque {
            return Err(AllowanceError::OverChequeLimit);
        }
        a.recent = last_day(&env, &a.recent, now);
        if a.recent.len() >= MAX_CHEQUES_A_DAY {
            return Err(AllowanceError::TooManyCheques);
        }
        if amount > a.per_day - spent(&a.recent) {
            return Err(AllowanceError::OverDayLimit);
        }
        if amount > a.balance {
            return Err(AllowanceError::NotEnoughLeft);
        }
        if memo.len() > MAX_MEMO {
            return Err(AllowanceError::MemoTooLong);
        }
        let me = env.current_contract_address();
        // This contract can't cash or return a cheque, so one made out to it would be stuck.
        if to == me {
            return Err(AllowanceError::InvalidRecipient);
        }

        a.balance -= amount;
        a.recent.push_back(Spend { at: now, amount });
        save(&env, id, &a);

        let cheques = Self::cheque(env.clone());
        // The cheque contract takes the money itself, so this contract signs for that one transfer.
        env.authorize_as_current_contract(vec![
            &env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: asset(&env).address,
                    fn_name: Symbol::new(&env, "transfer"),
                    args: (me.clone(), cheques.clone(), amount).into_val(&env),
                },
                sub_invocations: vec![&env],
            }),
        ]);
        let cheque =
            match ChequeClient::new(&env, &cheques).try_write(&me, &to, &amount, &due, &memo) {
                Ok(Ok(cheque)) => cheque,
                Err(Ok(e)) => return Err(e.into()),
                _ => return Err(AllowanceError::WriteFailed),
            };
        let owner_of = Key::OwnerOf(cheque);
        env.storage().persistent().set(&owner_of, &a.owner);
        bump(&env, &owner_of);
        AgentWrote {
            id,
            cheque,
            to,
            amount,
        }
        .publish(&env);
        Ok(cheque)
    }

    /// The owner stops the agent for good and takes back what's left. Cheques already written stay
    /// written. Works after the end date too.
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

    /// The largest cheque the agent could write right now. 0 once closed or over.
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
            max_days: MAX_DAYS,
            max_memo: MAX_MEMO,
        }
    }

    pub fn cheque(env: Env) -> Address {
        env.storage().instance().get(&Key::Cheque).unwrap()
    }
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
