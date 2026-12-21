//! Interfaces the pool calls: the cheque contract and a Blend v2 pool (the venue).
//! Declared here rather than linked, so the pool's wasm carries no other contract's exports.
//! The Blend types mirror `blend-contracts-v2` (pool/src/storage.rs, pool/src/pool/*.rs) field
//! for field: Soroban decodes structs by field name, so a missing or extra field fails to decode.

use soroban_sdk::{contractclient, contracttype, Address, Env, Map, String, Vec};

// ---------- cheque ----------

#[contracttype]
#[repr(u32)]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ChequeStatus {
    Open = 0,
    Settled = 1,
    Released = 2,
}

/// Mirrors `postdated_cheque::Cheque`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ChequeView {
    pub id: u64,
    pub payer: Address,
    pub holder: Address,
    pub amount: i128,
    pub due: u64,
    pub status: ChequeStatus,
    pub memo: String,
}

#[allow(dead_code)]
#[contractclient(name = "ChequeClient")]
pub trait ChequeApi {
    fn asset(env: Env) -> Address;
    fn get(env: Env, id: u64) -> ChequeView;
    fn transfer(env: Env, id: u64, from: Address, to: Address);
    fn settle(env: Env, id: u64);
}

// ---------- Blend v2 ----------

pub const REQUEST_SUPPLY: u32 = 0;
pub const REQUEST_WITHDRAW: u32 = 1;
/// Blend's `b_rate` has 12 decimals.
pub const B_RATE_SCALE: i128 = 1_000_000_000_000;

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

#[allow(dead_code)]
#[contractclient(name = "VenueClient")]
pub trait Venue {
    fn submit(
        env: Env,
        from: Address,
        spender: Address,
        to: Address,
        requests: Vec<Request>,
    ) -> Positions;
    fn get_positions(env: Env, address: Address) -> Positions;
    fn get_config(env: Env) -> PoolConfig;
    fn get_reserve(env: Env, asset: Address) -> Reserve;
}

/// Blend statuses 0 and 1 are active; 2 and 3 on ice; 4 and 5 frozen; 6 setup.
pub fn is_active(status: u32) -> bool {
    status <= 1
}
