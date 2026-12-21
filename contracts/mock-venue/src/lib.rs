//! A stand-in for a Blend v2 pool, used in tests (and on testnet only if a real Blend pool
//! can't be made active, labelled as a mock). Skeleton: constructor and status only.
#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, Address, Env};

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    Asset,
    Status,
}

#[contract]
pub struct MockVenue;

#[contractimpl]
impl MockVenue {
    pub fn __constructor(env: Env, admin: Address, asset: Address) {
        let s = env.storage().instance();
        s.set(&Key::Admin, &admin);
        s.set(&Key::Asset, &asset);
        s.set(&Key::Status, &0u32);
    }

    /// Admin only. Blend v2 statuses: 0 and 1 active, 2 and 3 on ice, 4 and 5 frozen, 6 setup.
    pub fn set_status(env: Env, status: u32) {
        let admin: Address = env.storage().instance().get(&Key::Admin).unwrap();
        admin.require_auth();
        env.storage().instance().set(&Key::Status, &status);
    }
}
