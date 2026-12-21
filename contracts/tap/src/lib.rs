//! The test-dollar tap: each new try-page account claims one grant, under a daily cap.
//! Rules and errors follow the Tap section of `spec/postdated.md`.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env,
};

#[cfg(test)]
mod test;

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum TapError {
    AlreadyClaimed = 1,
    Empty = 2,
    DailyCapReached = 3,
    NotAdmin = 4,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Claimed {
    #[topic]
    pub to: Address,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    Asset,
    Grant,
    DailyCap,
    Claimed(Address),
    /// Total paid on one UTC day (`timestamp / 86_400`). Temporary: it only matters that day.
    PaidOn(u64),
}

/// The cap counts real UTC days, not the demo `DAY_SECONDS`.
const UTC_DAY: u64 = 86_400;
/// Claimed flags are kept for about 60 days and refreshed on every claim check.
const CLAIMED_TTL: u32 = 60 * 17_280;
/// Day counters only need to outlive their day.
const DAY_TTL: u32 = 2 * 17_280;
const INSTANCE_BUMP_THRESHOLD: u32 = 30 * 17_280;

#[contract]
pub struct Tap;

#[contractimpl]
impl Tap {
    pub fn __constructor(env: Env, admin: Address, asset: Address, grant: i128, daily_cap: i128) {
        let s = env.storage().instance();
        s.set(&Key::Admin, &admin);
        s.set(&Key::Asset, &asset);
        s.set(&Key::Grant, &grant);
        s.set(&Key::DailyCap, &daily_cap);
        bump_instance(&env);
    }

    /// Pays the grant to `to`, once per address, within today's cap.
    pub fn claim(env: Env, to: Address) -> Result<i128, TapError> {
        to.require_auth();
        bump_instance(&env);
        let s = env.storage().instance();
        let grant: i128 = s.get(&Key::Grant).unwrap();
        let cap: i128 = s.get(&Key::DailyCap).unwrap();

        let claimed = Key::Claimed(to.clone());
        if env.storage().persistent().has(&claimed) {
            return Err(TapError::AlreadyClaimed);
        }
        let token = token::TokenClient::new(&env, &s.get::<_, Address>(&Key::Asset).unwrap());
        if token.balance(&env.current_contract_address()) < grant {
            return Err(TapError::Empty);
        }
        let day = Key::PaidOn(env.ledger().timestamp() / UTC_DAY);
        let paid: i128 = env.storage().temporary().get(&day).unwrap_or(0);
        if paid + grant > cap {
            return Err(TapError::DailyCapReached);
        }

        env.storage().persistent().set(&claimed, &true);
        env.storage()
            .persistent()
            .extend_ttl(&claimed, CLAIMED_TTL, CLAIMED_TTL);
        env.storage().temporary().set(&day, &(paid + grant));
        env.storage().temporary().extend_ttl(&day, DAY_TTL, DAY_TTL);
        Claimed {
            to: to.clone(),
            amount: grant,
        }
        .publish(&env);
        token.transfer(&env.current_contract_address(), &to, &grant);
        Ok(grant)
    }

    pub fn has_claimed(env: Env, who: Address) -> bool {
        env.storage().persistent().has(&Key::Claimed(who))
    }

    pub fn grant(env: Env) -> i128 {
        env.storage().instance().get(&Key::Grant).unwrap()
    }

    pub fn daily_cap(env: Env) -> i128 {
        env.storage().instance().get(&Key::DailyCap).unwrap()
    }

    /// Admin only. A cap of 0 stops all claims.
    pub fn set_daily_cap(env: Env, cap: i128) {
        admin(&env).require_auth();
        bump_instance(&env);
        env.storage().instance().set(&Key::DailyCap, &cap);
    }
}

fn admin(env: &Env) -> Address {
    env.storage().instance().get(&Key::Admin).unwrap()
}

fn bump_instance(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_BUMP_THRESHOLD.min(max), max);
}
