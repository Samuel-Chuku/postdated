//! MOCK VENUE. A stand-in for a Blend v2 pool, used in tests always, and on testnet only if a
//! real Blend pool can't be made active (then labelled as a mock everywhere it shows).
//!
//! It answers the Blend v2 calls the Postdated pool makes, with Blend's types field for field:
//! `submit` (Supply and Withdraw requests only), `get_positions`, `get_config`, `get_reserve`.
//! `b_rate` stays 1e12, so one bToken is always one unit of the asset. Like Blend, supplying is
//! refused when the status is above 3 (frozen), withdrawing is always allowed, and a withdrawal
//! larger than the position pays out the whole position.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, token, Address, Env,
    Map, Vec,
};

#[cfg(test)]
mod test;

const ONE: i128 = 1_000_000_000_000;

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum MockVenueError {
    InvalidPoolStatus = 1,
    UnsupportedRequest = 2,
    WrongAsset = 3,
    NegativeAmount = 4,
    BadStatus = 5,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Request {
    pub request_type: u32,
    pub address: Address,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Positions {
    pub liabilities: Map<u32, i128>,
    pub collateral: Map<u32, i128>,
    pub supply: Map<u32, i128>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PoolConfig {
    pub oracle: Address,
    pub min_collateral: i128,
    pub bstop_rate: u32,
    pub status: u32,
    pub max_positions: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReserveConfig {
    pub index: u32,
    pub decimals: u32,
    pub c_factor: u32,
    pub l_factor: u32,
    pub util: u32,
    pub max_util: u32,
    pub r_base: u32,
    pub r_one: u32,
    pub r_two: u32,
    pub r_three: u32,
    pub reactivity: u32,
    pub supply_cap: i128,
    pub enabled: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReserveData {
    pub d_rate: i128,
    pub b_rate: i128,
    pub ir_mod: i128,
    pub b_supply: i128,
    pub d_supply: i128,
    pub backstop_credit: i128,
    pub last_time: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Reserve {
    pub asset: Address,
    pub config: ReserveConfig,
    pub data: ReserveData,
    pub scalar: i128,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    Asset,
    Status,
    Total,
    Supply(Address),
}

const INSTANCE_BUMP_THRESHOLD: u32 = 30 * 17_280;

#[contract]
pub struct MockVenue;

#[contractimpl]
impl MockVenue {
    pub fn __constructor(env: Env, admin: Address, asset: Address) {
        let s = env.storage().instance();
        s.set(&Key::Admin, &admin);
        s.set(&Key::Asset, &asset);
        s.set(&Key::Status, &0u32);
        bump(&env);
    }

    /// Admin only. Blend v2 statuses: 0 and 1 active, 2 and 3 on ice, 4 and 5 frozen, 6 setup.
    pub fn set_status(env: Env, status: u32) {
        let admin: Address = env.storage().instance().get(&Key::Admin).unwrap();
        admin.require_auth();
        if status > 6 {
            panic_with_error!(&env, MockVenueError::BadStatus);
        }
        env.storage().instance().set(&Key::Status, &status);
        bump(&env);
    }

    /// Blend's submit for Supply (0) and Withdraw (1). `from` holds the position, `spender` pays in,
    /// `to` receives. Every party that isn't `from` must also sign, as in Blend.
    pub fn submit(
        env: Env,
        from: Address,
        spender: Address,
        to: Address,
        requests: Vec<Request>,
    ) -> Positions {
        from.require_auth();
        if spender != from {
            spender.require_auth();
        }
        if to != from {
            to.require_auth();
        }
        bump(&env);
        let asset: Address = env.storage().instance().get(&Key::Asset).unwrap();
        let status: u32 = env.storage().instance().get(&Key::Status).unwrap();
        let tok = token::TokenClient::new(&env, &asset);
        let me = env.current_contract_address();
        let mut pay_in = 0i128;
        let mut pay_out = 0i128;
        let mut bal = supply_of(&env, &from);
        let mut total: i128 = env.storage().instance().get(&Key::Total).unwrap_or(0);
        for r in requests.iter() {
            if r.amount < 0 {
                panic_with_error!(&env, MockVenueError::NegativeAmount);
            }
            if r.address != asset {
                panic_with_error!(&env, MockVenueError::WrongAsset);
            }
            match r.request_type {
                0 => {
                    if status > 3 {
                        panic_with_error!(&env, MockVenueError::InvalidPoolStatus);
                    }
                    bal += r.amount;
                    total += r.amount;
                    pay_in += r.amount;
                }
                1 => {
                    let out = r.amount.min(bal);
                    bal -= out;
                    total -= out;
                    pay_out += out;
                }
                _ => panic_with_error!(&env, MockVenueError::UnsupportedRequest),
            }
        }
        set_supply(&env, &from, bal);
        env.storage().instance().set(&Key::Total, &total);
        if pay_in > 0 {
            tok.transfer(&spender, &me, &pay_in);
        }
        if pay_out > 0 {
            tok.transfer(&me, &to, &pay_out);
        }
        positions(&env, bal)
    }

    pub fn get_positions(env: Env, address: Address) -> Positions {
        positions(&env, supply_of(&env, &address))
    }

    pub fn get_config(env: Env) -> PoolConfig {
        PoolConfig {
            oracle: env.current_contract_address(),
            min_collateral: 0,
            bstop_rate: 0,
            status: env.storage().instance().get(&Key::Status).unwrap(),
            max_positions: 4,
        }
    }

    pub fn get_reserve(env: Env, asset: Address) -> Reserve {
        let mine: Address = env.storage().instance().get(&Key::Asset).unwrap();
        if asset != mine {
            panic_with_error!(&env, MockVenueError::WrongAsset);
        }
        Reserve {
            asset,
            config: ReserveConfig {
                index: 0,
                decimals: 7,
                c_factor: 0,
                l_factor: 0,
                util: 0,
                max_util: 0,
                r_base: 0,
                r_one: 0,
                r_two: 0,
                r_three: 0,
                reactivity: 0,
                supply_cap: i128::MAX,
                enabled: true,
            },
            data: ReserveData {
                d_rate: ONE,
                b_rate: ONE,
                ir_mod: 10_000_000,
                b_supply: env.storage().instance().get(&Key::Total).unwrap_or(0),
                d_supply: 0,
                backstop_credit: 0,
                last_time: env.ledger().timestamp(),
            },
            scalar: 10_000_000,
        }
    }
}

fn supply_of(env: &Env, who: &Address) -> i128 {
    env.storage()
        .persistent()
        .get(&Key::Supply(who.clone()))
        .unwrap_or(0)
}

fn set_supply(env: &Env, who: &Address, v: i128) {
    let key = Key::Supply(who.clone());
    env.storage().persistent().set(&key, &v);
    let max = env.storage().max_ttl();
    env.storage().persistent().extend_ttl(&key, max, max);
}

fn positions(env: &Env, supply: i128) -> Positions {
    let mut s = Map::new(env);
    if supply > 0 {
        s.set(0, supply);
    }
    Positions {
        liabilities: Map::new(env),
        collateral: Map::new(env),
        supply: s,
    }
}

fn bump(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_BUMP_THRESHOLD.min(max), max);
}
