//! The Cash now pool. Skeleton: only the constructor exists so the workspace builds while the
//! cheque contract is built first. The full contract follows `spec/postdated.md`.
#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, Address, Env};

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
#[derive(Clone)]
enum Key {
    Admin,
    Init,
}

#[contract]
pub struct Pool;

#[contractimpl]
impl Pool {
    pub fn __constructor(env: Env, admin: Address, init: PoolInit) {
        env.storage().instance().set(&Key::Admin, &admin);
        env.storage().instance().set(&Key::Init, &init);
    }
}
