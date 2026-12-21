//! The Cash now pool: savers fund it, it buys cheques early at a discount, earns the discount as
//! they settle, and parks only spare cash in a fixed Blend venue while that venue is healthy.
//! Rules, errors, maths and events follow the Pool section of `spec/postdated.md`.
#![no_std]

mod ext;
#[cfg(test)]
mod test;

use ext::{
    is_active, ChequeClient, Request, VenueClient, B_RATE_SCALE, REQUEST_SUPPLY, REQUEST_WITHDRAW,
};
pub use ext::{ChequeStatus, ChequeView};
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    symbol_short, token, vec, Address, Env, IntoVal, Symbol,
};

const BPS: i128 = 10_000;
/// Accrual rates carry 9 extra decimals.
const RATE_SCALE: i128 = 1_000_000_000;
const MAX_RATE_BPS: u32 = 2_500;
const MAX_FEE_BPS: u32 = 2_000;
/// Overdue cheques settled before every deposit, withdraw and cash_now.
const AUTO_SETTLE: u32 = 5;
const MAX_SETTLE: u32 = 20;
const TTL_GRACE_SECONDS: u64 = 30 * 86_400;
const LEDGER_SECONDS: u64 = 5;
const INSTANCE_BUMP_THRESHOLD: u32 = 30 * 17_280;

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum PoolError {
    InvalidAmount = 1,
    ChequeNotOpen = 2,
    TooCloseToDue = 3,
    ChequeTooLarge = 4,
    BelowMinOut = 5,
    InsufficientLiquidity = 6,
    NotGuardian = 7,
    VenueNotActive = 8,
    VenueCapExceeded = 9,
    VenueHealthy = 10,
    InsufficientShares = 11,
    Paused = 12,
    WrongAsset = 13,
    NotAdmin = 14,
    ParamOutOfRange = 15,
    NotHolder = 16,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PoolInit {
    pub asset: Address,
    pub cheque: Address,
    pub venue: Address,
    pub treasury: Address,
    pub guardian: Address,
    pub day_seconds: u64,
    pub rate_bps: u32,
    pub fee_bps: u32,
    pub min_lead_days: u32,
    pub max_cheque: i128,
    pub max_venue_bps: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Quote {
    pub price: i128,
    pub fee: i128,
    pub face: i128,
    pub due: u64,
}

/// A cheque the pool paid for: its cost, when it was bought, and its straight-line accrual rate.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Held {
    pub cost: i128,
    pub start: u64,
    pub due: u64,
    pub face: i128,
    pub rate: i128,
}

/// Everything a dashboard needs to show the pool's value, read in one call.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PoolState {
    pub cash: i128,
    pub venue_value: i128,
    pub cost: i128,
    pub accrued: i128,
    pub value: i128,
    pub total_shares: i128,
    pub held: u32,
    pub paused: bool,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct DueItem {
    due: u64,
    id: u64,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    Init,
    Paused,
    Cash,
    TotalShares,
    SumC,
    SumR,
    SumK,
    QueueLen,
    Parked,
    Shares(Address),
    Held(u64),
    Queue(u32),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deposited {
    #[topic]
    pub saver: Address,
    pub amount: i128,
    pub shares: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Withdrawn {
    #[topic]
    pub saver: Address,
    pub shares: i128,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Cashed {
    #[topic]
    pub id: u64,
    pub holder: Address,
    pub price: i128,
    pub fee: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settled {
    #[topic]
    pub id: u64,
    pub face: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Parked {
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Unparked {
    pub amount: i128,
    pub by_guardian: bool,
}

/// The new value of an admin parameter.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ParamValue {
    Bps(u32),
    Paused(bool),
    Guardian(Address),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ParamSet {
    #[topic]
    pub name: Symbol,
    pub value: ParamValue,
}

#[contract]
pub struct Pool;

#[contractimpl]
impl Pool {
    /// `asset`, `cheque` and `venue` are fixed for life. Panics with `ParamOutOfRange` or
    /// `WrongAsset` if the parameters are out of bounds or the cheque contract uses another asset.
    pub fn __constructor(env: Env, admin: Address, init: PoolInit) {
        if init.rate_bps > MAX_RATE_BPS
            || init.fee_bps > MAX_FEE_BPS
            || init.max_venue_bps as i128 > BPS
            || init.day_seconds == 0
            || init.max_cheque <= 0
        {
            panic_with_error!(&env, PoolError::ParamOutOfRange);
        }
        if ChequeClient::new(&env, &init.cheque).asset() != init.asset {
            panic_with_error!(&env, PoolError::WrongAsset);
        }
        let s = env.storage().instance();
        s.set(&Key::Admin, &admin);
        s.set(&Key::Init, &init);
        s.set(&Key::Paused, &false);
        bump_instance(&env);
    }

    // ---------- savers ----------

    /// Mints shares at the current share price (the first deposit mints 1:1). Refused while paused.
    pub fn deposit(env: Env, saver: Address, amount: i128) -> Result<i128, PoolError> {
        saver.require_auth();
        bump_instance(&env);
        if paused(&env) {
            return Err(PoolError::Paused);
        }
        if amount <= 0 {
            return Err(PoolError::InvalidAmount);
        }
        let init = init(&env);
        settle_some(&env, &init, AUTO_SETTLE);
        let total = get(&env, &Key::TotalShares);
        let shares = if total == 0 {
            amount
        } else {
            let v = value(&env, &init);
            if v <= 0 {
                return Err(PoolError::InsufficientLiquidity);
            }
            amount * total / v
        };
        if shares <= 0 {
            return Err(PoolError::InvalidAmount);
        }
        add_shares(&env, &saver, shares);
        put(&env, &Key::TotalShares, total + shares);
        put(&env, &Key::Cash, get(&env, &Key::Cash) + amount);
        Deposited {
            saver: saver.clone(),
            amount,
            shares,
        }
        .publish(&env);
        asset(&env, &init).transfer(&saver, env.current_contract_address(), &amount);
        Ok(shares)
    }

    /// Burns shares for their value. Works while paused; pulls from the venue if cash is short.
    pub fn withdraw(env: Env, saver: Address, shares: i128) -> Result<i128, PoolError> {
        saver.require_auth();
        bump_instance(&env);
        if shares <= 0 {
            return Err(PoolError::InvalidAmount);
        }
        let held = shares_of(&env, &saver);
        if shares > held {
            return Err(PoolError::InsufficientShares);
        }
        let init = init(&env);
        settle_some(&env, &init, AUTO_SETTLE);
        let total = get(&env, &Key::TotalShares);
        let amount = shares * value(&env, &init) / total;
        if !ensure_cash(&env, &init, amount) {
            return Err(PoolError::InsufficientLiquidity);
        }
        add_shares(&env, &saver, -shares);
        put(&env, &Key::TotalShares, total - shares);
        put(&env, &Key::Cash, get(&env, &Key::Cash) - amount);
        Withdrawn {
            saver: saver.clone(),
            shares,
            amount,
        }
        .publish(&env);
        asset(&env, &init).transfer(&env.current_contract_address(), &saver, &amount);
        Ok(amount)
    }

    // ---------- holders ----------

    pub fn quote(env: Env, id: u64) -> Result<Quote, PoolError> {
        let init = init(&env);
        let c = open_cheque(&env, &init, id)?;
        let (price, fee) = price_and_fee(&init, c.amount, c.due, env.ledger().timestamp());
        Ok(Quote {
            price,
            fee,
            face: c.amount,
            due: c.due,
        })
    }

    /// Buys the holder's cheque now: pays `price` to the holder and `fee` to the treasury.
    pub fn cash_now(env: Env, holder: Address, id: u64, min_out: i128) -> Result<i128, PoolError> {
        holder.require_auth();
        bump_instance(&env);
        if paused(&env) {
            return Err(PoolError::Paused);
        }
        let init = init(&env);
        settle_some(&env, &init, AUTO_SETTLE);
        let c = open_cheque(&env, &init, id)?;
        if c.holder != holder {
            return Err(PoolError::NotHolder);
        }
        let now = env.ledger().timestamp();
        let min_lead = init.day_seconds * init.min_lead_days as u64;
        if c.due <= now || c.due - now < min_lead {
            return Err(PoolError::TooCloseToDue);
        }
        if c.amount > init.max_cheque {
            return Err(PoolError::ChequeTooLarge);
        }
        let (price, fee) = price_and_fee(&init, c.amount, c.due, now);
        if price < min_out {
            return Err(PoolError::BelowMinOut);
        }
        let cost = price + fee;
        if !ensure_cash(&env, &init, cost) {
            return Err(PoolError::InsufficientLiquidity);
        }

        let rate = (c.amount - cost) * RATE_SCALE / (c.due - now) as i128;
        let h = Held {
            cost,
            start: now,
            due: c.due,
            face: c.amount,
            rate,
        };
        save_held(&env, id, &h);
        put(&env, &Key::SumC, get(&env, &Key::SumC) + cost);
        put(&env, &Key::SumR, get(&env, &Key::SumR) + rate);
        put(&env, &Key::SumK, get(&env, &Key::SumK) + rate * now as i128);
        put(&env, &Key::Cash, get(&env, &Key::Cash) - cost);
        queue_push(&env, DueItem { due: c.due, id });
        Cashed {
            id,
            holder: holder.clone(),
            price,
            fee,
        }
        .publish(&env);

        let me = env.current_contract_address();
        ChequeClient::new(&env, &init.cheque).transfer(&id, &holder, &me);
        let tok = asset(&env, &init);
        tok.transfer(&me, &holder, &price);
        if fee > 0 {
            tok.transfer(&me, &init.treasury, &fee);
        }
        Ok(price)
    }

    /// Anyone: settles up to `max` (at most 20) overdue cheques the pool holds, oldest due first.
    pub fn settle_due(env: Env, max: u32) -> u32 {
        bump_instance(&env);
        let init = init(&env);
        settle_some(&env, &init, max.min(MAX_SETTLE))
    }

    // ---------- venue ----------

    /// Guardian only: supplies spare cash to the venue while it is active, up to `max_venue_bps`.
    pub fn park(env: Env, caller: Address, amount: i128) -> Result<(), PoolError> {
        caller.require_auth();
        bump_instance(&env);
        let init = init(&env);
        if caller != init.guardian {
            return Err(PoolError::NotGuardian);
        }
        if amount <= 0 {
            return Err(PoolError::InvalidAmount);
        }
        let venue = VenueClient::new(&env, &init.venue);
        if !is_active(venue.get_config().status) {
            return Err(PoolError::VenueNotActive);
        }
        let parked = venue_value(&env, &init);
        if (parked + amount) * BPS > init.max_venue_bps as i128 * value(&env, &init) {
            return Err(PoolError::VenueCapExceeded);
        }
        let cash = get(&env, &Key::Cash);
        if amount > cash {
            return Err(PoolError::InsufficientLiquidity);
        }
        put(&env, &Key::Cash, cash - amount);
        env.storage().instance().set(&Key::Parked, &true);
        Parked { amount }.publish(&env);

        let me = env.current_contract_address();
        // The token transfer is a sub-call of the venue's submit, so the pool authorises it itself.
        env.authorize_as_current_contract(vec![
            &env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: init.asset.clone(),
                    fn_name: Symbol::new(&env, "transfer"),
                    args: (me.clone(), init.venue.clone(), amount).into_val(&env),
                },
                sub_invocations: vec![&env],
            }),
        ]);
        venue.submit(
            &me,
            &me,
            &me,
            &vec![
                &env,
                Request {
                    request_type: REQUEST_SUPPLY,
                    address: init.asset.clone(),
                    amount,
                },
            ],
        );
        Ok(())
    }

    /// The guardian any time; anyone once the venue is not active. Pulls up to `amount` back to cash.
    pub fn unpark(env: Env, caller: Address, amount: i128) -> Result<i128, PoolError> {
        caller.require_auth();
        bump_instance(&env);
        if amount <= 0 {
            return Err(PoolError::InvalidAmount);
        }
        let init = init(&env);
        let by_guardian = caller == init.guardian;
        if !by_guardian && is_active(VenueClient::new(&env, &init.venue).get_config().status) {
            return Err(PoolError::VenueHealthy);
        }
        Ok(pull(&env, &init, amount, by_guardian, true))
    }

    // ---------- admin ----------

    pub fn set_rate(env: Env, rate_bps: u32) -> Result<(), PoolError> {
        let mut i = admin_init(&env);
        if rate_bps > MAX_RATE_BPS {
            return Err(PoolError::ParamOutOfRange);
        }
        i.rate_bps = rate_bps;
        save_init(&env, &i, "rate", ParamValue::Bps(rate_bps));
        Ok(())
    }

    pub fn set_fee(env: Env, fee_bps: u32) -> Result<(), PoolError> {
        let mut i = admin_init(&env);
        if fee_bps > MAX_FEE_BPS {
            return Err(PoolError::ParamOutOfRange);
        }
        i.fee_bps = fee_bps;
        save_init(&env, &i, "fee", ParamValue::Bps(fee_bps));
        Ok(())
    }

    pub fn set_guardian(env: Env, guardian: Address) -> Result<(), PoolError> {
        let mut i = admin_init(&env);
        i.guardian = guardian.clone();
        save_init(&env, &i, "guardian", ParamValue::Guardian(guardian));
        Ok(())
    }

    /// Pausing stops deposits and cash-outs. Withdrawals, settling and unparking stay open.
    pub fn set_paused(env: Env, paused: bool) -> Result<(), PoolError> {
        admin_init(&env);
        env.storage().instance().set(&Key::Paused, &paused);
        ParamSet {
            name: symbol_short!("paused"),
            value: ParamValue::Paused(paused),
        }
        .publish(&env);
        Ok(())
    }

    // ---------- reads ----------

    pub fn state(env: Env) -> PoolState {
        let init = init(&env);
        let cash = get(&env, &Key::Cash);
        let venue_value = venue_value(&env, &init);
        let cost = get(&env, &Key::SumC);
        let accrued = accrued(&env);
        PoolState {
            cash,
            venue_value,
            cost,
            accrued,
            value: cash + venue_value + cost + accrued,
            total_shares: get(&env, &Key::TotalShares),
            held: env.storage().instance().get(&Key::QueueLen).unwrap_or(0),
            paused: paused(&env),
        }
    }

    pub fn shares(env: Env, saver: Address) -> i128 {
        shares_of(&env, &saver)
    }

    pub fn held(env: Env, id: u64) -> Option<Held> {
        env.storage().persistent().get(&Key::Held(id))
    }

    pub fn config(env: Env) -> PoolInit {
        init(&env)
    }

    pub fn admin(env: Env) -> Address {
        env.storage().instance().get(&Key::Admin).unwrap()
    }
}

// ---------- pricing and value ----------

/// `price = floor(F × YEAR × 10000 / (YEAR × 10000 + rate × s))`, `fee = floor((F − price) × fee / 10000)`.
pub(crate) fn price_and_fee(init: &PoolInit, face: i128, due: u64, now: u64) -> (i128, i128) {
    let year = 365 * init.day_seconds as i128;
    let s = due.saturating_sub(now) as i128;
    let price = face * year * BPS / (year * BPS + init.rate_bps as i128 * s);
    let fee = (face - price) * init.fee_bps as i128 / BPS;
    (price, fee)
}

fn accrued(env: &Env) -> i128 {
    let r = get(env, &Key::SumR);
    let k = get(env, &Key::SumK);
    ((r * env.ledger().timestamp() as i128 - k) / RATE_SCALE).max(0)
}

fn value(env: &Env, init: &PoolInit) -> i128 {
    get(env, &Key::Cash) + venue_value(env, init) + get(env, &Key::SumC) + accrued(env)
}

/// Supply bTokens × `b_rate` / 1e12. Not read at all when nothing is parked.
fn venue_value(env: &Env, init: &PoolInit) -> i128 {
    if !env.storage().instance().get(&Key::Parked).unwrap_or(false) {
        return 0;
    }
    let venue = VenueClient::new(env, &init.venue);
    let me = env.current_contract_address();
    let reserve = venue.get_reserve(&init.asset);
    let b = venue
        .get_positions(&me)
        .supply
        .get(reserve.config.index)
        .unwrap_or(0);
    b * reserve.data.b_rate / B_RATE_SCALE
}

/// Makes sure the pool has `need` in cash, pulling the shortfall from the venue if it can.
fn ensure_cash(env: &Env, init: &PoolInit, need: i128) -> bool {
    let cash = get(env, &Key::Cash);
    if cash >= need {
        return true;
    }
    pull(env, init, need - cash, false, false);
    get(env, &Key::Cash) >= need
}

/// Withdraws up to `amount` from the venue into cash and returns what arrived. With `strict`,
/// a venue failure fails the call; otherwise it pulls nothing and the caller decides.
fn pull(env: &Env, init: &PoolInit, amount: i128, by_guardian: bool, strict: bool) -> i128 {
    let want = amount.min(venue_value(env, init));
    if want <= 0 {
        return 0;
    }
    let me = env.current_contract_address();
    let venue = VenueClient::new(env, &init.venue);
    let tok = asset(env, init);
    let before = tok.balance(&me);
    let req = vec![
        env,
        Request {
            request_type: REQUEST_WITHDRAW,
            address: init.asset.clone(),
            amount: want,
        },
    ];
    if strict {
        venue.submit(&me, &me, &me, &req);
    } else if venue.try_submit(&me, &me, &me, &req).is_err() {
        return 0;
    }
    let got = tok.balance(&me) - before;
    put(env, &Key::Cash, get(env, &Key::Cash) + got);
    let reserve = venue.get_reserve(&init.asset);
    let left = venue
        .get_positions(&me)
        .supply
        .get(reserve.config.index)
        .unwrap_or(0);
    env.storage().instance().set(&Key::Parked, &(left > 0));
    Unparked {
        amount: got,
        by_guardian,
    }
    .publish(env);
    got
}

// ---------- settling ----------

/// Settles up to `max` held cheques that are due, oldest due first. Each one moves its terms out
/// of the running sums and its face into cash. Never iterates more than `max` entries.
fn settle_some(env: &Env, init: &PoolInit, max: u32) -> u32 {
    let now = env.ledger().timestamp();
    let cheque = ChequeClient::new(env, &init.cheque);
    let mut done = 0;
    while done < max {
        let Some(top) = queue_peek(env) else { break };
        if top.due > now {
            break;
        }
        if cheque.try_settle(&top.id).is_err() {
            // Someone else may have settled it already; the face then reached the pool anyway.
            match cheque.try_get(&top.id) {
                Ok(Ok(c)) if c.status == ChequeStatus::Settled => {}
                _ => break,
            }
        }
        queue_pop(env);
        let h: Held = env.storage().persistent().get(&Key::Held(top.id)).unwrap();
        env.storage().persistent().remove(&Key::Held(top.id));
        put(env, &Key::SumC, get(env, &Key::SumC) - h.cost);
        put(env, &Key::SumR, get(env, &Key::SumR) - h.rate);
        put(
            env,
            &Key::SumK,
            get(env, &Key::SumK) - h.rate * h.start as i128,
        );
        put(env, &Key::Cash, get(env, &Key::Cash) + h.face);
        Settled {
            id: top.id,
            face: h.face,
        }
        .publish(env);
        done += 1;
    }
    done
}

// ---------- due-ordered queue: a binary min-heap kept one entry per slot ----------

fn before(a: &DueItem, b: &DueItem) -> bool {
    (a.due, a.id) < (b.due, b.id)
}

fn queue_len(env: &Env) -> u32 {
    env.storage().instance().get(&Key::QueueLen).unwrap_or(0)
}

fn slot(env: &Env, i: u32) -> DueItem {
    env.storage().persistent().get(&Key::Queue(i)).unwrap()
}

fn set_slot(env: &Env, i: u32, item: &DueItem) {
    let key = Key::Queue(i);
    env.storage().persistent().set(&key, item);
    let ttl = ttl_ledgers(env.ledger().timestamp(), item.due, env.storage().max_ttl());
    env.storage().persistent().extend_ttl(&key, ttl, ttl);
}

fn queue_peek(env: &Env) -> Option<DueItem> {
    if queue_len(env) == 0 {
        None
    } else {
        Some(slot(env, 0))
    }
}

fn queue_push(env: &Env, item: DueItem) {
    let mut i = queue_len(env);
    env.storage().instance().set(&Key::QueueLen, &(i + 1));
    while i > 0 {
        let parent = (i - 1) / 2;
        let p = slot(env, parent);
        if !before(&item, &p) {
            break;
        }
        set_slot(env, i, &p);
        i = parent;
    }
    set_slot(env, i, &item);
}

fn queue_pop(env: &Env) {
    let len = queue_len(env) - 1;
    env.storage().instance().set(&Key::QueueLen, &len);
    let last = slot(env, len);
    env.storage().persistent().remove(&Key::Queue(len));
    if len == 0 {
        return;
    }
    let mut i = 0;
    loop {
        let l = 2 * i + 1;
        if l >= len {
            break;
        }
        let mut c = l;
        let mut child = slot(env, l);
        if l + 1 < len {
            let r = slot(env, l + 1);
            if before(&r, &child) {
                c = l + 1;
                child = r;
            }
        }
        if !before(&child, &last) {
            break;
        }
        set_slot(env, i, &child);
        i = c;
    }
    set_slot(env, i, &last);
}

// ---------- storage helpers ----------

fn init(env: &Env) -> PoolInit {
    env.storage().instance().get(&Key::Init).unwrap()
}

/// Requires the admin's signature and returns the parameters for editing.
fn admin_init(env: &Env) -> PoolInit {
    let admin: Address = env.storage().instance().get(&Key::Admin).unwrap();
    admin.require_auth();
    bump_instance(env);
    init(env)
}

fn save_init(env: &Env, i: &PoolInit, name: &str, value: ParamValue) {
    env.storage().instance().set(&Key::Init, i);
    ParamSet {
        name: Symbol::new(env, name),
        value,
    }
    .publish(env);
}

fn paused(env: &Env) -> bool {
    env.storage().instance().get(&Key::Paused).unwrap_or(false)
}

fn get(env: &Env, key: &Key) -> i128 {
    env.storage().instance().get(key).unwrap_or(0)
}

fn put(env: &Env, key: &Key, v: i128) {
    env.storage().instance().set(key, &v);
}

fn shares_of(env: &Env, who: &Address) -> i128 {
    env.storage()
        .persistent()
        .get(&Key::Shares(who.clone()))
        .unwrap_or(0)
}

fn add_shares(env: &Env, who: &Address, delta: i128) {
    let key = Key::Shares(who.clone());
    let next = shares_of(env, who) + delta;
    if next == 0 {
        env.storage().persistent().remove(&key);
    } else {
        env.storage().persistent().set(&key, &next);
        let max = env.storage().max_ttl();
        env.storage().persistent().extend_ttl(&key, max, max);
    }
}

fn save_held(env: &Env, id: u64, h: &Held) {
    let key = Key::Held(id);
    env.storage().persistent().set(&key, h);
    let ttl = ttl_ledgers(env.ledger().timestamp(), h.due, env.storage().max_ttl());
    env.storage().persistent().extend_ttl(&key, ttl, ttl);
}

fn open_cheque(env: &Env, init: &PoolInit, id: u64) -> Result<ChequeView, PoolError> {
    match ChequeClient::new(env, &init.cheque).try_get(&id) {
        Ok(Ok(c)) if c.status == ChequeStatus::Open => Ok(c),
        _ => Err(PoolError::ChequeNotOpen),
    }
}

fn asset<'a>(env: &'a Env, init: &PoolInit) -> token::TokenClient<'a> {
    token::TokenClient::new(env, &init.asset)
}

pub(crate) fn ttl_ledgers(now: u64, due: u64, max_ttl: u32) -> u32 {
    let seconds = due.saturating_sub(now).saturating_add(TTL_GRACE_SECONDS);
    seconds.div_ceil(LEDGER_SECONDS).min(max_ttl as u64) as u32
}

fn bump_instance(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_BUMP_THRESHOLD.min(max), max);
}
