#![allow(dead_code)]

use postdated_cheque::{Cheques, ChequesClient};
use postdated_mock_venue::{MockVenue, MockVenueClient};
use postdated_pool::{Pool, PoolClient, PoolInit};
use postdated_tap::{Tap, TapClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, Env, String,
};

/// One USDC in 7-decimal units.
pub const U: i128 = 10_000_000;
/// Real days in tests; pricing is identical at the 4-second demo day.
pub const DAY: u64 = 86_400;
pub const T0: u64 = 1_000_000;

/// Test vector from spec/postdated.md: 2,000 USDC, 30 days, 7%, 10% fee.
pub const FACE: i128 = 2_000 * U;
pub const PRICE: i128 = 19_885_589_757;
pub const FEE: i128 = 11_441_024;
pub const SAVER_GAIN: i128 = FACE - PRICE - FEE; // 102_969_219

#[macro_export]
macro_rules! assert_err {
    ($res:expr, $err:expr) => {
        match $res {
            Err(Ok(e)) => assert_eq!(e, $err),
            other => panic!("expected {:?}, got {:?}", $err, other),
        }
    };
}

pub struct World {
    pub env: Env,
    pub usdc: Address,
    pub cheque_id: Address,
    pub pool_id: Address,
    pub venue_id: Address,
    pub tap_id: Address,
    pub admin: Address,
    pub treasury: Address,
    pub guardian: Address,
    pub payer: Address,
    pub ada: Address,
    pub saver: Address,
    pub late: Address,
    pub stranger: Address,
}

pub fn world() -> World {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);

    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);
    let guardian = Address::generate(&env);
    let payer = Address::generate(&env);
    let ada = Address::generate(&env);
    let saver = Address::generate(&env);
    let late = Address::generate(&env);
    let stranger = Address::generate(&env);

    let usdc = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let cheque_id = env.register(Cheques, (usdc.clone(), DAY, 1u32, 180u32));
    let venue_id = env.register(MockVenue, (admin.clone(), usdc.clone()));
    let pool_id = env.register(
        Pool,
        (
            admin.clone(),
            PoolInit {
                asset: usdc.clone(),
                cheque: cheque_id.clone(),
                venue: venue_id.clone(),
                treasury: treasury.clone(),
                guardian: guardian.clone(),
                day_seconds: DAY,
                rate_bps: 700,
                fee_bps: 1000,
                min_lead_days: 1,
                max_cheque: 10_000 * U,
                max_venue_bps: 5000,
            },
        ),
    );
    let tap_id = env.register(Tap, (admin.clone(), usdc.clone(), 2_500 * U, 5_000 * U));

    let mint = StellarAssetClient::new(&env, &usdc);
    for who in [&payer, &saver, &late, &stranger] {
        mint.mint(who, &(100_000 * U));
    }
    mint.mint(&tap_id, &(100_000 * U));

    World {
        env,
        usdc,
        cheque_id,
        pool_id,
        venue_id,
        tap_id,
        admin,
        treasury,
        guardian,
        payer,
        ada,
        saver,
        late,
        stranger,
    }
}

impl World {
    pub fn tok(&self) -> TokenClient<'_> {
        TokenClient::new(&self.env, &self.usdc)
    }
    pub fn cheque(&self) -> ChequesClient<'_> {
        ChequesClient::new(&self.env, &self.cheque_id)
    }
    pub fn pool(&self) -> PoolClient<'_> {
        PoolClient::new(&self.env, &self.pool_id)
    }
    pub fn venue(&self) -> MockVenueClient<'_> {
        MockVenueClient::new(&self.env, &self.venue_id)
    }
    pub fn tap(&self) -> TapClient<'_> {
        TapClient::new(&self.env, &self.tap_id)
    }
    pub fn bal(&self, who: &Address) -> i128 {
        self.tok().balance(who)
    }
    pub fn at(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }
    pub fn memo(&self) -> String {
        String::from_str(&self.env, "invoice 42")
    }
    /// Payer writes a cheque to Ada, due `days` after T0.
    pub fn write(&self, amount: i128, days: u64) -> u64 {
        self.cheque().write(
            &self.payer,
            &self.ada,
            &amount,
            &(T0 + days * DAY),
            &self.memo(),
        )
    }
}
