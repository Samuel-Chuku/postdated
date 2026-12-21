//! Postdated cheques: money is locked when a cheque is written, the payer can never take it back,
//! and it pays exactly once, to whoever holds the cheque on its due date.
//!
//! No admin, no pause, no upgrade. Rules, errors and events follow `spec/postdated.md`.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env, String,
};

#[cfg(test)]
mod test;

#[contracttype]
#[repr(u32)]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    Open = 0,
    Settled = 1,
    Released = 2,
}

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

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum ChequeError {
    InvalidAmount = 1,
    DueTooSoon = 2,
    DueTooFar = 3,
    NotFound = 4,
    NotHolder = 5,
    NotOpen = 6,
    NotDue = 7,
    PastDue = 8,
    InvalidRecipient = 9,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Written {
    #[topic]
    pub id: u64,
    pub payer: Address,
    pub holder: Address,
    pub amount: i128,
    pub due: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Transferred {
    #[topic]
    pub id: u64,
    pub from: Address,
    pub to: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settled {
    #[topic]
    pub id: u64,
    pub holder: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Released {
    #[topic]
    pub id: u64,
    pub holder: Address,
    pub payer: Address,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Asset,
    MinLead,
    MaxTerm,
    NextId,
    Cheque(u64),
}

/// Real seconds kept after the due date, whatever `DAY_SECONDS` is, so an unsettled cheque
/// is never archived before it pays.
const TTL_GRACE_SECONDS: u64 = 30 * 86_400;
/// Assumed ledger close time when turning seconds into a TTL. Lower means a longer TTL.
const LEDGER_SECONDS: u64 = 5;
/// The contract instance lives as long as the network allows; it is refreshed on every call.
const INSTANCE_BUMP_THRESHOLD: u32 = 30 * 17_280;

#[contract]
pub struct Cheques;

#[contractimpl]
impl Cheques {
    /// `asset` is fixed for life. Lead and term are counted in `day_seconds` days.
    pub fn __constructor(
        env: Env,
        asset: Address,
        day_seconds: u64,
        min_lead_days: u32,
        max_term_days: u32,
    ) {
        let s = env.storage().instance();
        s.set(&Key::Asset, &asset);
        s.set(&Key::MinLead, &(day_seconds * min_lead_days as u64));
        s.set(&Key::MaxTerm, &(day_seconds * max_term_days as u64));
        s.set(&Key::NextId, &1u64);
        bump_instance(&env);
    }

    /// Locks exactly `amount` from the payer for `to`, payable from `due`. Returns the new id.
    pub fn write(
        env: Env,
        payer: Address,
        to: Address,
        amount: i128,
        due: u64,
        memo: String,
    ) -> Result<u64, ChequeError> {
        payer.require_auth();
        bump_instance(&env);
        if amount <= 0 {
            return Err(ChequeError::InvalidAmount);
        }
        let s = env.storage().instance();
        let now = env.ledger().timestamp();
        let min_lead: u64 = s.get(&Key::MinLead).unwrap();
        let max_term: u64 = s.get(&Key::MaxTerm).unwrap();
        // If now + lead overflows, no due date is far enough away.
        match now.checked_add(min_lead) {
            Some(earliest) if due >= earliest => {}
            _ => return Err(ChequeError::DueTooSoon),
        }
        if due > now.saturating_add(max_term) {
            return Err(ChequeError::DueTooFar);
        }
        if to == env.current_contract_address() {
            return Err(ChequeError::InvalidRecipient);
        }

        let id: u64 = s.get(&Key::NextId).unwrap();
        s.set(&Key::NextId, &(id + 1));
        let cheque = Cheque {
            id,
            payer: payer.clone(),
            holder: to.clone(),
            amount,
            due,
            status: Status::Open,
            memo,
        };
        save(&env, &cheque);
        Written {
            id,
            payer: payer.clone(),
            holder: to,
            amount,
            due,
        }
        .publish(&env);

        asset(&env).transfer(&payer, env.current_contract_address(), &amount);
        Ok(id)
    }

    /// The asset every cheque is written in, fixed at deploy. The pool checks it matches its own.
    pub fn asset(env: Env) -> Address {
        env.storage().instance().get(&Key::Asset).unwrap()
    }

    pub fn get(env: Env, id: u64) -> Result<Cheque, ChequeError> {
        let c = load(&env, id)?;
        bump(&env, &c);
        Ok(c)
    }

    /// The holder passes the cheque on before its due date.
    pub fn transfer(env: Env, id: u64, from: Address, to: Address) -> Result<(), ChequeError> {
        bump_instance(&env);
        let mut c = load(&env, id)?;
        open_before_due(&env, &c)?;
        if c.holder != from {
            return Err(ChequeError::NotHolder);
        }
        if to == env.current_contract_address() {
            return Err(ChequeError::InvalidRecipient);
        }
        from.require_auth();
        c.holder = to.clone();
        save(&env, &c);
        Transferred { id, from, to }.publish(&env);
        Ok(())
    }

    /// Anyone may settle a due cheque; it always pays the current holder, once.
    pub fn settle(env: Env, id: u64) -> Result<(), ChequeError> {
        bump_instance(&env);
        let mut c = load(&env, id)?;
        if c.status != Status::Open {
            return Err(ChequeError::NotOpen);
        }
        if env.ledger().timestamp() < c.due {
            return Err(ChequeError::NotDue);
        }
        c.status = Status::Settled;
        save(&env, &c);
        Settled {
            id,
            holder: c.holder.clone(),
            amount: c.amount,
        }
        .publish(&env);
        asset(&env).transfer(&env.current_contract_address(), &c.holder, &c.amount);
        Ok(())
    }

    /// Only the holder can hand the money back to the payer, and only before the due date.
    /// There is no cancel: a payer calling this gets `NotHolder`.
    pub fn release(env: Env, id: u64, holder: Address) -> Result<(), ChequeError> {
        bump_instance(&env);
        let mut c = load(&env, id)?;
        open_before_due(&env, &c)?;
        if c.holder != holder {
            return Err(ChequeError::NotHolder);
        }
        holder.require_auth();
        c.status = Status::Released;
        save(&env, &c);
        Released {
            id,
            holder,
            payer: c.payer.clone(),
            amount: c.amount,
        }
        .publish(&env);
        asset(&env).transfer(&env.current_contract_address(), &c.payer, &c.amount);
        Ok(())
    }
}

fn open_before_due(env: &Env, c: &Cheque) -> Result<(), ChequeError> {
    if c.status != Status::Open {
        return Err(ChequeError::NotOpen);
    }
    if env.ledger().timestamp() >= c.due {
        return Err(ChequeError::PastDue);
    }
    Ok(())
}

fn asset(env: &Env) -> token::TokenClient<'_> {
    let a: Address = env.storage().instance().get(&Key::Asset).unwrap();
    token::TokenClient::new(env, &a)
}

fn load(env: &Env, id: u64) -> Result<Cheque, ChequeError> {
    env.storage()
        .persistent()
        .get(&Key::Cheque(id))
        .ok_or(ChequeError::NotFound)
}

fn save(env: &Env, c: &Cheque) {
    env.storage().persistent().set(&Key::Cheque(c.id), c);
    bump(env, c);
}

/// Keeps the cheque entry alive until at least `due + 30 days`, capped at the network maximum.
fn bump(env: &Env, c: &Cheque) {
    let ledgers = ttl_ledgers(env.ledger().timestamp(), c.due, env.storage().max_ttl());
    env.storage()
        .persistent()
        .extend_ttl(&Key::Cheque(c.id), ledgers, ledgers);
}

pub(crate) fn ttl_ledgers(now: u64, due: u64, max_ttl: u32) -> u32 {
    let seconds = due.saturating_sub(now).saturating_add(TTL_GRACE_SECONDS);
    let ledgers = seconds.div_ceil(LEDGER_SECONDS);
    ledgers.min(max_ttl as u64) as u32
}

fn bump_instance(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_BUMP_THRESHOLD.min(max), max);
}
