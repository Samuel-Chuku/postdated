//! Pool unit tests: each named for the attack it refuses. A valid call, then the same call
//! changed one thing at a time.
extern crate std;

use super::*;
use postdated_cheque::{Cheques, ChequesClient};
use postdated_mock_venue::{MockVenue, MockVenueClient};
use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger as _, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    Address, Env, Event as _, IntoVal, String,
};

const U: i128 = 10_000_000;
const DAY: u64 = 86_400;
const T0: u64 = 1_000_000;
const FACE: i128 = 2_000 * U;
const PRICE: i128 = 19_885_589_757;
const FEE: i128 = 11_441_024;

struct T {
    env: Env,
    usdc: Address,
    cheque: Address,
    venue: Address,
    pool: Address,
    admin: Address,
    treasury: Address,
    guardian: Address,
    payer: Address,
    ada: Address,
    bob: Address,
    saver: Address,
    eve: Address,
}

fn init_for(t: &T, day: u64) -> PoolInit {
    PoolInit {
        asset: t.usdc.clone(),
        cheque: t.cheque.clone(),
        venue: t.venue.clone(),
        treasury: t.treasury.clone(),
        guardian: t.guardian.clone(),
        day_seconds: day,
        rate_bps: 700,
        fee_bps: 1000,
        min_lead_days: 1,
        max_cheque: 10_000 * U,
        max_venue_bps: 5000,
    }
}

fn setup_with(day: u64) -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    env.ledger().set_max_entry_ttl(3_110_400);
    let a = || Address::generate(&env);
    let (admin, treasury, guardian, payer, ada, bob, saver, eve) =
        (a(), a(), a(), a(), a(), a(), a(), a());
    let usdc = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let cheque = env.register(Cheques, (usdc.clone(), day, 1u32, 180u32));
    let venue = env.register(MockVenue, (admin.clone(), usdc.clone()));
    let mut t = T {
        env: env.clone(),
        usdc: usdc.clone(),
        cheque,
        venue,
        pool: usdc.clone(),
        admin: admin.clone(),
        treasury,
        guardian,
        payer: payer.clone(),
        ada,
        bob,
        saver: saver.clone(),
        eve: eve.clone(),
    };
    t.pool = env.register(Pool, (admin, init_for(&t, day)));
    let mint = StellarAssetClient::new(&env, &usdc);
    for who in [&payer, &saver, &eve] {
        mint.mint(who, &(1_000_000 * U));
    }
    t
}

fn setup() -> T {
    setup_with(DAY)
}

impl T {
    fn p(&self) -> PoolClient<'_> {
        PoolClient::new(&self.env, &self.pool)
    }
    fn c(&self) -> ChequesClient<'_> {
        ChequesClient::new(&self.env, &self.cheque)
    }
    fn v(&self) -> MockVenueClient<'_> {
        MockVenueClient::new(&self.env, &self.venue)
    }
    fn bal(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.usdc).balance(who)
    }
    fn at(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }
    fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }
    fn write_to(&self, to: &Address, amount: i128, days: u64) -> u64 {
        let due = self.now() + days * DAY;
        self.c().write(
            &self.payer,
            to,
            &amount,
            &due,
            &String::from_str(&self.env, "inv"),
        )
    }
    fn write(&self, amount: i128, days: u64) -> u64 {
        self.write_to(&self.ada, amount, days)
    }
    fn fund(&self, amount: i128) -> i128 {
        self.p().deposit(&self.saver, &amount)
    }
    fn no_auths(&self) {
        self.env.set_auths(&[]);
    }
    /// The test budget accumulates across calls, and its test-only shadow budget (auth recording,
    /// diagnostics; no effect on fees) can overflow before the real one. Start each simulated
    /// transaction afresh with no limit, then `fits` checks the real cost against the network's.
    fn fresh(&self) {
        self.env.cost_estimate().budget().reset_unlimited();
    }
    /// The real cost since `fresh` fits one transaction: 100M CPU instructions, 40 MiB memory.
    fn fits(&self, what: &str) {
        let b = self.env.cost_estimate().budget();
        assert!(
            b.cpu_instruction_cost() < 100_000_000,
            "{what}: cpu {}",
            b.cpu_instruction_cost()
        );
        assert!(
            b.memory_bytes_cost() < 41_943_040,
            "{what}: mem {}",
            b.memory_bytes_cost()
        );
    }
}

macro_rules! assert_err {
    ($res:expr, $err:expr) => {
        match $res {
            Err(Ok(e)) => assert_eq!(e, $err),
            other => panic!("expected {:?}, got {:?}", $err, other),
        }
    };
}

// ---------- pricing ----------

#[test]
fn quote_is_the_same_at_the_demo_day_and_a_real_day() {
    let real = setup();
    let demo = setup_with(4);
    real.fund(10_000 * U);
    demo.fund(10_000 * U);
    let a = real.write(FACE, 30);
    let b = demo.c().write(
        &demo.payer,
        &demo.ada,
        &FACE,
        &(T0 + 30 * 4),
        &String::from_str(&demo.env, ""),
    );
    let (qa, qb) = (real.p().quote(&a), demo.p().quote(&b));
    assert_eq!((qa.price, qa.fee), (PRICE, FEE));
    assert_eq!((qb.price, qb.fee), (PRICE, FEE));
}

#[test]
fn price_rounds_down_so_the_holder_never_gets_more_than_the_formula() {
    let t = setup();
    for (face, days) in [
        (1i128, 1u64),
        (3, 7),
        (999_999_999, 45),
        (10_000 * U, 180),
        (7 * U + 3, 2),
    ] {
        let i = t.p().config();
        let (price, fee) = price_and_fee(&i, face, T0 + days * DAY, T0);
        let year = 365 * DAY as i128;
        let exact_num = face * year * 10_000;
        let den = year * 10_000 + 700 * (days * DAY) as i128;
        assert!(price * den <= exact_num && (price + 1) * den > exact_num);
        assert!(fee * 10_000 <= (face - price) * 1000);
        assert!(price + fee <= face);
    }
}

#[test]
fn a_cheque_at_its_due_date_is_priced_at_face() {
    let t = setup();
    let (price, fee) = price_and_fee(&t.p().config(), FACE, T0, T0 + 5);
    assert_eq!((price, fee), (FACE, 0));
}

#[test]
fn quote_of_an_unknown_cheque_is_refused() {
    let t = setup();
    assert_err!(t.p().try_quote(&9), PoolError::ChequeNotOpen);
}

#[test]
fn quote_of_a_released_cheque_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    t.c().release(&id, &t.ada);
    assert_err!(t.p().try_quote(&id), PoolError::ChequeNotOpen);
}

#[test]
fn quote_tracks_the_clock() {
    let t = setup();
    let id = t.write(FACE, 30);
    let early = t.p().quote(&id).price;
    t.at(T0 + 15 * DAY);
    let later = t.p().quote(&id).price;
    assert!(later > early && later < FACE);
}

// ---------- cash_now ----------

#[test]
fn cash_now_with_only_the_holders_signature_works() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.no_auths();
    t.env.mock_auths(&[MockAuth {
        address: &t.ada,
        invoke: &MockAuthInvoke {
            contract: &t.pool,
            fn_name: "cash_now",
            args: (&t.ada, id, PRICE).into_val(&t.env),
            sub_invokes: &[MockAuthInvoke {
                contract: &t.cheque,
                fn_name: "transfer",
                args: (id, &t.ada, &t.pool).into_val(&t.env),
                sub_invokes: &[],
            }],
        },
    }]);
    assert_eq!(t.p().cash_now(&t.ada, &id, &PRICE), PRICE);
    assert_eq!(t.bal(&t.ada), PRICE);
}

#[test]
fn cash_now_without_the_holders_signature_is_refused() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.no_auths();
    assert!(t.p().try_cash_now(&t.ada, &id, &0).is_err());
    assert_eq!(t.bal(&t.ada), 0);
}

#[test]
fn a_stranger_signing_cash_now_for_the_holder_is_refused() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.no_auths();
    t.env.mock_auths(&[MockAuth {
        address: &t.eve,
        invoke: &MockAuthInvoke {
            contract: &t.pool,
            fn_name: "cash_now",
            args: (&t.ada, id, 0i128).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(t.p().try_cash_now(&t.ada, &id, &0).is_err());
    t.env.mock_all_auths();
    assert_eq!(t.c().get(&id).holder, t.ada);
}

#[test]
fn cashing_the_same_cheque_twice_is_refused() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    assert_err!(t.p().try_cash_now(&t.ada, &id, &0), PoolError::NotHolder);
    assert_eq!(t.bal(&t.ada), PRICE);
}

#[test]
fn the_buyer_of_a_cheque_can_cash_it_and_the_seller_cannot() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.c().transfer(&id, &t.ada, &t.bob);
    assert_err!(t.p().try_cash_now(&t.ada, &id, &0), PoolError::NotHolder);
    assert_eq!(t.p().cash_now(&t.bob, &id, &0), PRICE);
}

#[test]
fn cash_now_of_an_unknown_cheque_is_refused() {
    let t = setup();
    t.fund(10_000 * U);
    assert_err!(
        t.p().try_cash_now(&t.ada, &42, &0),
        PoolError::ChequeNotOpen
    );
}

#[test]
fn cash_now_of_a_released_cheque_is_refused() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.c().release(&id, &t.ada);
    assert_err!(
        t.p().try_cash_now(&t.ada, &id, &0),
        PoolError::ChequeNotOpen
    );
}

#[test]
fn cash_now_exactly_at_the_minimum_lead_is_allowed() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.at(T0 + 29 * DAY);
    t.p().cash_now(&t.ada, &id, &0);
}

#[test]
fn cash_now_one_second_inside_the_minimum_lead_is_refused() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.at(T0 + 29 * DAY + 1);
    assert_err!(
        t.p().try_cash_now(&t.ada, &id, &0),
        PoolError::TooCloseToDue
    );
}

#[test]
fn cash_now_after_the_due_date_is_refused() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.at(T0 + 31 * DAY);
    assert_err!(
        t.p().try_cash_now(&t.ada, &id, &0),
        PoolError::TooCloseToDue
    );
}

#[test]
fn cash_now_at_exactly_the_size_limit_is_allowed() {
    let t = setup();
    t.fund(20_000 * U);
    let id = t.write(10_000 * U, 30);
    t.p().cash_now(&t.ada, &id, &0);
}

#[test]
fn cash_now_at_exactly_min_out_is_allowed() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    assert_eq!(t.p().cash_now(&t.ada, &id, &PRICE), PRICE);
}

#[test]
fn cash_now_one_unit_short_of_cash_is_refused() {
    let t = setup();
    t.fund(PRICE + FEE - 1);
    let id = t.write(FACE, 30);
    assert_err!(
        t.p().try_cash_now(&t.ada, &id, &0),
        PoolError::InsufficientLiquidity
    );
}

#[test]
fn cash_now_with_exactly_enough_cash_empties_it() {
    let t = setup();
    t.fund(PRICE + FEE);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    assert_eq!(t.bal(&t.pool), 0);
    assert_eq!(t.p().state().cash, 0);
}

#[test]
fn cash_now_pulls_from_the_venue_when_cash_is_short() {
    let t = setup();
    t.fund(4_000 * U);
    t.p().park(&t.guardian, &(2_000 * U));
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    assert_eq!(t.bal(&t.ada), PRICE);
    let s = t.p().state();
    assert_eq!(s.cash + s.venue_value, 4_000 * U - PRICE - FEE);
}

#[test]
fn cash_now_does_not_change_the_pools_value() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    let before = t.p().state().value;
    t.p().cash_now(&t.ada, &id, &0);
    assert_eq!(t.p().state().value, before);
}

#[test]
fn cash_now_emits_cashed() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    let want = Cashed {
        id,
        holder: t.ada.clone(),
        price: PRICE,
        fee: FEE,
    };
    let evs = t.env.events().all().filter_by_contract(&t.pool);
    assert!(evs.events().contains(&want.to_xdr(&t.env, &t.pool)));
}

#[test]
fn with_no_fee_the_treasury_gets_nothing_and_the_holder_the_same_price() {
    let t = setup();
    t.p().set_fee(&0);
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    assert_eq!(t.p().cash_now(&t.ada, &id, &0), PRICE);
    assert_eq!(t.bal(&t.treasury), 0);
}

#[test]
fn a_cheque_handed_to_the_pool_without_payment_does_not_count_as_value() {
    let t = setup();
    t.fund(1_000 * U);
    let id = t.write(FACE, 30);
    t.c().transfer(&id, &t.ada, &t.pool);
    assert_eq!(t.p().state().value, 1_000 * U);
    assert_eq!(t.p().held(&id), None);
}

// ---------- deposit and withdraw ----------

#[test]
fn deposit_of_zero_or_less_is_refused() {
    let t = setup();
    assert_err!(t.p().try_deposit(&t.saver, &0), PoolError::InvalidAmount);
    assert_err!(t.p().try_deposit(&t.saver, &-U), PoolError::InvalidAmount);
}

#[test]
fn deposit_without_the_savers_signature_is_refused() {
    let t = setup();
    t.no_auths();
    assert!(t.p().try_deposit(&t.saver, &U).is_err());
}

#[test]
fn a_dust_deposit_that_would_mint_no_shares_is_refused() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    t.at(T0 + 20 * DAY);
    assert_err!(t.p().try_deposit(&t.eve, &1), PoolError::InvalidAmount);
}

#[test]
fn sending_tokens_straight_to_the_pool_does_not_move_the_share_price() {
    let t = setup();
    t.fund(1);
    TokenClient::new(&t.env, &t.usdc).transfer(&t.eve, &t.pool, &(1_000 * U));
    let shares = t.p().deposit(&t.payer, &(500 * U));
    assert_eq!(shares, 500 * U);
}

#[test]
fn a_later_deposit_pays_for_the_accrued_gain() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    t.at(T0 + 15 * DAY);
    let shares = t.p().deposit(&t.eve, &(10_000 * U));
    assert!(shares < 10_000 * U);
}

#[test]
fn a_deposit_after_due_does_not_capture_the_gain_of_an_unsettled_cheque() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    t.at(T0 + 30 * DAY);
    let shares = t.p().deposit(&t.eve, &(10_000 * U));
    let out = t.p().withdraw(&t.eve, &shares);
    assert!(out <= 10_000 * U);
}

#[test]
fn withdraw_of_zero_or_less_is_refused() {
    let t = setup();
    t.fund(U);
    assert_err!(t.p().try_withdraw(&t.saver, &0), PoolError::InvalidAmount);
    assert_err!(t.p().try_withdraw(&t.saver, &-1), PoolError::InvalidAmount);
}

#[test]
fn withdrawing_one_share_more_than_held_is_refused() {
    let t = setup();
    let shares = t.fund(10 * U);
    assert_err!(
        t.p().try_withdraw(&t.saver, &(shares + 1)),
        PoolError::InsufficientShares
    );
}

#[test]
fn a_stranger_cannot_withdraw_against_someone_elses_shares() {
    let t = setup();
    t.fund(10 * U);
    assert_err!(
        t.p().try_withdraw(&t.eve, &U),
        PoolError::InsufficientShares
    );
}

#[test]
fn withdraw_without_the_savers_signature_is_refused() {
    let t = setup();
    let shares = t.fund(10 * U);
    t.no_auths();
    assert!(t.p().try_withdraw(&t.saver, &shares).is_err());
}

#[test]
fn withdraw_cannot_take_money_lent_out_as_cheques() {
    let t = setup();
    let shares = t.fund(PRICE + FEE + U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    assert_err!(
        t.p().try_withdraw(&t.saver, &shares),
        PoolError::InsufficientLiquidity
    );
    t.p().withdraw(&t.saver, &(U / 2));
}

#[test]
fn many_small_withdrawals_never_pay_more_than_one_large_one() {
    let t = setup();
    let shares = t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    t.at(T0 + 30 * DAY);
    t.p().settle_due(&5);
    let mut got = 0;
    let step = shares / 7 + 3;
    let mut left = shares;
    while left > 0 {
        let s = step.min(left);
        got += t.p().withdraw(&t.saver, &s);
        left -= s;
    }
    assert!(got <= 10_000 * U + (FACE - PRICE - FEE));
}

#[test]
fn deposit_and_withdraw_emit_their_events() {
    let t = setup();
    let shares = t.fund(5 * U);
    let dep = Deposited {
        saver: t.saver.clone(),
        amount: 5 * U,
        shares,
    };
    assert!(t
        .env
        .events()
        .all()
        .filter_by_contract(&t.pool)
        .events()
        .contains(&dep.to_xdr(&t.env, &t.pool)));
    t.p().withdraw(&t.saver, &shares);
    let wd = Withdrawn {
        saver: t.saver.clone(),
        shares,
        amount: 5 * U,
    };
    assert!(t
        .env
        .events()
        .all()
        .filter_by_contract(&t.pool)
        .events()
        .contains(&wd.to_xdr(&t.env, &t.pool)));
}

// ---------- settling ----------

#[test]
fn settle_due_with_nothing_due_settles_nothing() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    t.at(T0 + 30 * DAY - 1);
    assert_eq!(t.p().settle_due(&5), 0);
    assert!(t.p().held(&id).is_some());
}

#[test]
fn settle_due_settles_oldest_due_first_whatever_the_order_bought() {
    let t = setup();
    t.fund(100_000 * U);
    let days = [40u64, 10, 70, 20, 60, 30, 50, 15, 65, 25];
    let ids: std::vec::Vec<u64> = days.iter().map(|d| t.write(100 * U, *d)).collect();
    for id in &ids {
        t.p().cash_now(&t.ada, id, &0);
    }
    let mut order: std::vec::Vec<(u64, u64)> =
        days.iter().zip(ids.iter()).map(|(d, i)| (*d, *i)).collect();
    order.sort();
    for (n, (d, id)) in order.iter().enumerate() {
        t.fresh();
        t.at(T0 + d * DAY);
        assert_eq!(t.p().settle_due(&1), 1, "settling #{n}");
        assert!(
            t.p().held(id).is_none(),
            "cheque due day {d} should be settled"
        );
        for (d2, id2) in order.iter().skip(n + 1) {
            assert!(
                t.p().held(id2).is_some(),
                "cheque due day {d2} settled too early"
            );
        }
    }
    assert_eq!(t.p().state().held, 0);
}

#[test]
fn settle_due_stops_at_max_and_never_exceeds_twenty() {
    let t = setup();
    t.fund(1_000_000 * U);
    for _ in 0..25 {
        t.fresh();
        let id = t.write(10 * U, 10);
        t.p().cash_now(&t.ada, &id, &0);
    }
    t.at(T0 + 10 * DAY);
    t.fresh();
    assert_eq!(t.p().settle_due(&3), 3);
    t.fresh();
    assert_eq!(t.p().settle_due(&1_000), 20);
    t.fits("settling 20");
    t.fresh();
    assert_eq!(t.p().settle_due(&1_000), 2);
}

#[test]
fn a_cheque_settled_directly_on_the_cheque_contract_is_still_counted() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    t.at(T0 + 30 * DAY);
    t.c().settle(&id);
    assert_eq!(t.p().settle_due(&5), 1);
    let s = t.p().state();
    assert_eq!(s.cash, 10_000 * U - PRICE - FEE + FACE);
    assert_eq!(s.cash, t.bal(&t.pool));
}

#[test]
fn after_settling_everything_the_value_is_all_cash() {
    let t = setup();
    t.fund(50_000 * U);
    for d in [5u64, 9, 13] {
        let id = t.write(1_000 * U, d);
        t.p().cash_now(&t.ada, &id, &0);
    }
    t.at(T0 + 13 * DAY);
    t.p().settle_due(&20);
    let s = t.p().state();
    assert_eq!((s.cost, s.accrued, s.held), (0, 0, 0));
    assert_eq!(s.value, s.cash);
    assert_eq!(s.cash, t.bal(&t.pool));
}

#[test]
fn deposit_settles_overdue_cheques_first() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    t.at(T0 + 31 * DAY);
    t.p().deposit(&t.eve, &U);
    assert!(t.p().held(&id).is_none());
}

#[test]
fn settle_emits_settled_with_the_face() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    t.at(T0 + 30 * DAY);
    t.p().settle_due(&5);
    let want = Settled { id, face: FACE };
    assert!(t
        .env
        .events()
        .all()
        .filter_by_contract(&t.pool)
        .events()
        .contains(&want.to_xdr(&t.env, &t.pool)));
}

// ---------- park and unpark ----------

#[test]
fn park_works_with_only_the_guardians_signature() {
    let t = setup();
    t.fund(10_000 * U);
    t.no_auths();
    t.env.mock_auths(&[MockAuth {
        address: &t.guardian,
        invoke: &MockAuthInvoke {
            contract: &t.pool,
            fn_name: "park",
            args: (&t.guardian, 1_000 * U).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    t.p().park(&t.guardian, &(1_000 * U));
    assert_eq!(t.bal(&t.venue), 1_000 * U);
}

#[test]
fn unpark_works_with_only_the_guardians_signature() {
    let t = setup();
    t.fund(10_000 * U);
    t.p().park(&t.guardian, &(1_000 * U));
    t.no_auths();
    t.env.mock_auths(&[MockAuth {
        address: &t.guardian,
        invoke: &MockAuthInvoke {
            contract: &t.pool,
            fn_name: "unpark",
            args: (&t.guardian, 1_000 * U).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert_eq!(t.p().unpark(&t.guardian, &(1_000 * U)), 1_000 * U);
    assert_eq!(t.bal(&t.pool), 10_000 * U);
}

#[test]
fn park_without_the_guardians_signature_is_refused() {
    let t = setup();
    t.fund(10_000 * U);
    t.no_auths();
    assert!(t.p().try_park(&t.guardian, &U).is_err());
}

#[test]
fn park_of_zero_or_less_is_refused() {
    let t = setup();
    t.fund(10_000 * U);
    assert_err!(t.p().try_park(&t.guardian, &0), PoolError::InvalidAmount);
    assert_err!(t.p().try_park(&t.guardian, &-U), PoolError::InvalidAmount);
}

#[test]
fn park_in_a_frozen_venue_is_refused() {
    let t = setup();
    t.fund(10_000 * U);
    t.v().set_status(&4);
    assert_err!(t.p().try_park(&t.guardian, &U), PoolError::VenueNotActive);
}

#[test]
fn park_in_a_venue_still_being_set_up_is_refused() {
    let t = setup();
    t.fund(10_000 * U);
    t.v().set_status(&6);
    assert_err!(t.p().try_park(&t.guardian, &U), PoolError::VenueNotActive);
}

#[test]
fn park_in_an_on_ice_venue_is_refused_at_status_two() {
    let t = setup();
    t.fund(10_000 * U);
    t.v().set_status(&2);
    assert_err!(t.p().try_park(&t.guardian, &U), PoolError::VenueNotActive);
}

#[test]
fn park_at_status_one_is_allowed() {
    let t = setup();
    t.fund(10_000 * U);
    t.v().set_status(&1);
    t.p().park(&t.guardian, &U);
}

#[test]
fn park_more_than_cash_is_refused_even_under_the_cap() {
    let t = setup();
    t.fund(4_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    // value ~ 4,000; cap 2,000; cash ~ 2,010 after the purchase, so 2,000 fits the cap but
    // a second small park after it does not fit the cash.
    t.p().park(&t.guardian, &(2_000 * U));
    assert!(t.p().try_park(&t.guardian, &(20 * U)).is_err());
}

#[test]
fn the_venue_cap_counts_cheques_in_the_pools_value() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    t.p().park(&t.guardian, &(5_000 * U));
    assert_err!(t.p().try_park(&t.guardian, &1), PoolError::VenueCapExceeded);
}

#[test]
fn parking_and_unparking_do_not_change_the_pools_value() {
    let t = setup();
    t.fund(10_000 * U);
    t.p().park(&t.guardian, &(3_000 * U));
    assert_eq!(t.p().state().value, 10_000 * U);
    t.p().unpark(&t.guardian, &(1_000 * U));
    let s = t.p().state();
    assert_eq!(
        (s.value, s.cash, s.venue_value),
        (10_000 * U, 8_000 * U, 2_000 * U)
    );
}

#[test]
fn the_guardian_can_unpark_from_a_healthy_venue() {
    let t = setup();
    t.fund(10_000 * U);
    t.p().park(&t.guardian, &(3_000 * U));
    assert_eq!(t.p().unpark(&t.guardian, &(3_000 * U)), 3_000 * U);
}

#[test]
fn unpark_of_more_than_is_parked_pulls_everything_and_no_more() {
    let t = setup();
    t.fund(10_000 * U);
    t.p().park(&t.guardian, &(3_000 * U));
    assert_eq!(t.p().unpark(&t.guardian, &i128::MAX), 3_000 * U);
    assert_eq!(t.p().state().venue_value, 0);
    assert_eq!(t.p().unpark(&t.guardian, &U), 0);
}

#[test]
fn unpark_of_zero_or_less_is_refused() {
    let t = setup();
    assert_err!(t.p().try_unpark(&t.guardian, &0), PoolError::InvalidAmount);
}

#[test]
fn a_stranger_can_unpark_from_a_venue_on_ice_or_frozen() {
    for status in [2u32, 3, 4, 5, 6] {
        let t = setup();
        t.fund(10_000 * U);
        t.p().park(&t.guardian, &(1_000 * U));
        t.v().set_status(&status);
        assert_eq!(
            t.p().unpark(&t.eve, &(1_000 * U)),
            1_000 * U,
            "status {status}"
        );
    }
}

#[test]
fn a_stranger_cannot_unpark_from_an_active_venue_at_status_one() {
    let t = setup();
    t.fund(10_000 * U);
    t.p().park(&t.guardian, &(1_000 * U));
    t.v().set_status(&1);
    assert_err!(t.p().try_unpark(&t.eve, &U), PoolError::VenueHealthy);
}

#[test]
fn unparked_money_goes_to_the_pool_never_to_the_caller() {
    let t = setup();
    t.fund(10_000 * U);
    t.p().park(&t.guardian, &(1_000 * U));
    t.v().set_status(&3);
    let eve_before = t.bal(&t.eve);
    t.p().unpark(&t.eve, &(1_000 * U));
    assert_eq!(t.bal(&t.eve), eve_before);
    assert_eq!(t.bal(&t.pool), 10_000 * U);
}

#[test]
fn park_and_unpark_emit_their_events() {
    let t = setup();
    t.fund(10_000 * U);
    t.p().park(&t.guardian, &(1_000 * U));
    let parked = Parked { amount: 1_000 * U };
    assert!(t
        .env
        .events()
        .all()
        .filter_by_contract(&t.pool)
        .events()
        .contains(&parked.to_xdr(&t.env, &t.pool)));
    t.v().set_status(&3);
    t.p().unpark(&t.eve, &(1_000 * U));
    let un = Unparked {
        amount: 1_000 * U,
        by_guardian: false,
    };
    assert!(t
        .env
        .events()
        .all()
        .filter_by_contract(&t.pool)
        .events()
        .contains(&un.to_xdr(&t.env, &t.pool)));
}

// ---------- admin ----------

#[test]
fn rate_and_fee_at_their_limits_are_allowed() {
    let t = setup();
    t.p().set_rate(&2500);
    t.p().set_fee(&2000);
    let i = t.p().config();
    assert_eq!((i.rate_bps, i.fee_bps), (2500, 2000));
}

#[test]
fn a_new_guardian_replaces_the_old_one() {
    let t = setup();
    t.fund(10_000 * U);
    t.p().set_guardian(&t.bob);
    assert_err!(t.p().try_park(&t.guardian, &U), PoolError::NotGuardian);
    t.p().park(&t.bob, &U);
}

#[test]
fn a_stranger_signing_set_rate_is_refused() {
    let t = setup();
    t.no_auths();
    t.env.mock_auths(&[MockAuth {
        address: &t.eve,
        invoke: &MockAuthInvoke {
            contract: &t.pool,
            fn_name: "set_rate",
            args: (2500u32,).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(t.p().try_set_rate(&2500).is_err());
    t.env.mock_all_auths();
    assert_eq!(t.p().config().rate_bps, 700);
}

#[test]
fn set_fee_without_the_admin_is_refused() {
    let t = setup();
    t.no_auths();
    assert!(t.p().try_set_fee(&0).is_err());
}

#[test]
fn unpausing_reopens_deposits() {
    let t = setup();
    t.p().set_paused(&true);
    assert_err!(t.p().try_deposit(&t.saver, &U), PoolError::Paused);
    t.p().set_paused(&false);
    t.fund(U);
}

#[test]
fn pause_never_blocks_settling_or_pulling_out_of_a_bad_venue() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    t.p().park(&t.guardian, &(1_000 * U));
    t.p().set_paused(&true);
    t.v().set_status(&4);
    t.p().unpark(&t.eve, &(1_000 * U));
    t.at(T0 + 30 * DAY);
    assert_eq!(t.p().settle_due(&5), 1);
}

#[test]
fn a_fee_change_does_not_touch_cheques_already_bought() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    t.p().set_fee(&2000);
    assert_eq!(t.p().held(&id).unwrap().cost, PRICE + FEE);
}

#[test]
fn param_changes_are_announced() {
    let t = setup();
    t.p().set_rate(&900);
    let want = ParamSet {
        name: Symbol::new(&t.env, "rate"),
        value: ParamValue::Bps(900),
    };
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.pool),
        [want.to_xdr(&t.env, &t.pool)]
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #15)")]
fn a_pool_cannot_be_deployed_with_an_abusive_rate() {
    let t = setup();
    let mut i = init_for(&t, DAY);
    i.rate_bps = 2501;
    t.env.register(Pool, (t.admin.clone(), i));
}

#[test]
#[should_panic(expected = "Error(Contract, #15)")]
fn a_pool_cannot_be_deployed_with_a_venue_cap_over_100_percent() {
    let t = setup();
    let mut i = init_for(&t, DAY);
    i.max_venue_bps = 10_001;
    t.env.register(Pool, (t.admin.clone(), i));
}

#[test]
#[should_panic(expected = "Error(Contract, #13)")]
fn a_pool_cannot_be_deployed_against_a_cheque_contract_in_another_asset() {
    let t = setup();
    let other = t
        .env
        .register_stellar_asset_contract_v2(t.admin.clone())
        .address();
    let mut i = init_for(&t, DAY);
    i.asset = other;
    t.env.register(Pool, (t.admin.clone(), i));
}

// ---------- limits, one step either side ----------

#[test]
fn a_pool_can_be_deployed_exactly_at_every_limit() {
    let t = setup();
    let mut i = init_for(&t, DAY);
    (i.rate_bps, i.fee_bps, i.max_venue_bps, i.max_cheque) = (2_500, 2_000, 10_000, 1);
    let id = t.env.register(Pool, (t.admin.clone(), i.clone()));
    assert_eq!(PoolClient::new(&t.env, &id).config(), i);
}

#[test]
#[should_panic(expected = "Error(Contract, #15)")]
fn a_pool_cannot_be_deployed_with_an_abusive_fee() {
    let t = setup();
    let mut i = init_for(&t, DAY);
    i.fee_bps = 2_001;
    t.env.register(Pool, (t.admin.clone(), i));
}

#[test]
#[should_panic(expected = "Error(Contract, #15)")]
fn a_pool_cannot_be_deployed_with_a_day_of_no_length() {
    let t = setup();
    let i = init_for(&t, 0);
    t.env.register(Pool, (t.admin.clone(), i));
}

#[test]
#[should_panic(expected = "Error(Contract, #15)")]
fn a_pool_cannot_be_deployed_with_a_cheque_limit_of_zero() {
    let t = setup();
    let mut i = init_for(&t, DAY);
    i.max_cheque = 0;
    t.env.register(Pool, (t.admin.clone(), i));
}

#[test]
fn a_two_day_minimum_lead_is_counted_in_whole_days() {
    let mut t = setup();
    let mut i = init_for(&t, DAY);
    i.min_lead_days = 2;
    t.pool = t.env.register(Pool, (t.admin.clone(), i));
    t.fund(10_000 * U);
    let id = t.write(FACE, 2);
    t.at(T0 + 1);
    assert_err!(
        t.p().try_cash_now(&t.ada, &id, &0),
        PoolError::TooCloseToDue
    );
    t.at(T0);
    t.p().cash_now(&t.ada, &id, &0);
}

#[test]
fn parking_all_the_cash_is_allowed_and_a_little_more_is_not() {
    let mut t = setup();
    let mut i = init_for(&t, DAY);
    i.max_venue_bps = 10_000;
    t.pool = t.env.register(Pool, (t.admin.clone(), i));
    t.fund(4_000 * U);
    // The cheque keeps the pool's value above its cash, so the cap allows more than there is.
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    let cash = t.p().state().cash;
    assert_err!(
        t.p().try_park(&t.guardian, &(cash + U)),
        PoolError::InsufficientLiquidity
    );
    t.p().park(&t.guardian, &cash);
    assert_eq!(t.p().state().cash, 0);
}

// ---------- money moves exactly as much as it should ----------

#[test]
fn cash_now_pulls_only_the_shortfall_from_the_venue() {
    let t = setup();
    t.fund(4_000 * U);
    t.p().park(&t.guardian, &(2_000 * U));
    let id = t.write(3_000 * U, 30);
    t.p().cash_now(&t.ada, &id, &0);
    let s = t.p().state();
    assert_eq!(s.cash, 0);
    assert!(s.venue_value > 1_000 * U, "left {}", s.venue_value);
}

#[test]
fn with_no_fee_nothing_is_transferred_to_the_treasury() {
    let t = setup();
    t.p().set_fee(&0);
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    // One token movement: the price, to the holder.
    let evs = t.env.events().all().filter_by_contract(&t.usdc);
    assert_eq!(evs.events().len(), 1);
}

#[test]
fn an_empty_venue_position_is_marked_as_nothing_parked() {
    let t = setup();
    t.fund(4_000 * U);
    let parked = || {
        t.env.as_contract(&t.pool, || {
            t.env.storage().instance().get::<_, bool>(&Key::Parked)
        })
    };
    t.p().park(&t.guardian, &(1_000 * U));
    t.p().unpark(&t.guardian, &(400 * U));
    assert_eq!(parked(), Some(true));
    t.p().unpark(&t.guardian, &(1_000 * U));
    assert_eq!(parked(), Some(false));
}

#[test]
fn a_settle_that_fails_leaves_the_cheque_held_and_adds_no_cash() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    let before = t.p().state();
    t.at(T0 + 30 * DAY);
    // Empty the cheque contract behind its back, so its payment to the pool fails.
    let tok = TokenClient::new(&t.env, &t.usdc);
    tok.transfer(&t.cheque, &t.eve, &FACE);
    assert_eq!(t.p().settle_due(&5), 0);
    assert_eq!(t.p().state().cash, before.cash);
    assert!(t.p().held(&id).is_some());
    // Once it can pay, the same cheque settles.
    tok.transfer(&t.eve, &t.cheque, &FACE);
    assert_eq!(t.p().settle_due(&5), 1);
    assert_eq!(t.p().state().cash, before.cash + FACE);
}

// ---------- the due-ordered queue ----------

#[test]
fn a_cheque_is_never_due_before_itself_and_ties_go_to_the_lower_number() {
    let item = |due, id| DueItem { due, id };
    assert!(!before(&item(5, 1), &item(5, 1)));
    assert!(before(&item(5, 1), &item(5, 2)));
    assert!(before(&item(4, 9), &item(5, 1)));
}

#[test]
fn the_queue_gives_cheques_back_oldest_due_first_in_every_order_bought() {
    let t = setup();
    const N: u64 = 6;
    let mut order: std::vec::Vec<u64> = (1..=N).collect();
    let mut c = [0usize; N as usize];
    let check = |order: &[u64]| {
        t.fresh();
        t.env.as_contract(&t.pool, || {
            for &due in order {
                queue_push(&t.env, DueItem { due, id: due });
            }
            for want in 1..=order.len() as u64 {
                assert_eq!(queue_peek(&t.env).unwrap().due, want, "bought {order:?}");
                queue_pop(&t.env);
            }
            assert!(queue_peek(&t.env).is_none());
        });
    };
    // An order that goes wrong if a slot's parent is off by one; no order of 8 or fewer shows it.
    check(&[2, 7, 1, 4, 10, 6, 3, 9, 5, 8]);
    // Heap's algorithm: all 720 orders of six.
    check(&order);
    let mut i = 0;
    while i < N as usize {
        if c[i] < i {
            order.swap(if i % 2 == 0 { 0 } else { c[i] }, i);
            check(&order);
            c[i] += 1;
            i = 0;
        } else {
            c[i] = 0;
            i += 1;
        }
    }
}

// ---------- ttl ----------

#[test]
fn a_call_renews_the_pool_once_under_30_days_are_left() {
    use soroban_sdk::testutils::storage::Instance as _;
    const MAX_TTL: u32 = 3_110_400;
    let t = setup();
    t.env.ledger().set_min_persistent_entry_ttl(MAX_TTL);
    let id = t.env.register(Pool, (t.admin.clone(), init_for(&t, DAY)));
    let ttl = || {
        t.env
            .as_contract(&id, || t.env.storage().instance().get_ttl())
    };
    let seq = t.env.ledger().sequence();
    t.env
        .ledger()
        .set_sequence_number(seq + ttl() - (30 * 17_280 - 1));
    assert_eq!(ttl(), 30 * 17_280 - 1);
    PoolClient::new(&t.env, &id).settle_due(&1);
    assert!(ttl() >= MAX_TTL - 1, "ttl {}", ttl());
}

#[test]
fn a_held_cheque_record_outlives_its_due_date() {
    let t = setup();
    t.fund(10_000 * U);
    let id = t.write(FACE, 30);
    t.p().cash_now(&t.ada, &id, &0);
    let ttl = t.env.as_contract(&t.pool, || {
        use soroban_sdk::testutils::storage::Persistent as _;
        t.env.storage().persistent().get_ttl(&Key::Held(id))
    });
    assert!(ttl >= ((60 * DAY) / 5) as u32 - 1);
}

#[test]
fn pool_ttl_is_capped_at_the_network_maximum() {
    assert_eq!(ttl_ledgers(0, u64::MAX, 1_000), 1_000);
    assert_eq!(ttl_ledgers(0, 0, 3_110_400), (30 * DAY / 5) as u32);
}

// ---------- invariant over random actions ----------

/// Random deposits, cash-outs, settles, parks, unparks, withdrawals and time jumps.
/// After each step: the pool's books match its tokens, savers never get out more than they put in
/// plus the discounts earned, and the share price never falls (beyond one unit of rounding).
#[test]
fn books_balance_and_share_price_never_falls_over_random_actions() {
    let t = setup();
    let savers = [t.saver.clone(), t.eve.clone(), t.payer.clone()];
    let mut seed: u64 = 0xC0FFEE;
    let mut next = || {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        seed >> 33
    };
    let mut cheques: std::vec::Vec<u64> = std::vec::Vec::new();
    let (mut paid_in, mut paid_out, mut earned) = (0i128, 0i128, 0i128);
    let mut last = t.p().state();
    for step in 0..400 {
        t.fresh();
        match next() % 8 {
            0 | 1 => {
                let who = &savers[(next() % 3) as usize];
                let amt = (next() % 5_000 + 1) as i128 * U;
                if t.p().try_deposit(who, &amt).is_ok() {
                    paid_in += amt;
                }
            }
            2 => {
                let who = &savers[(next() % 3) as usize];
                let have = t.p().shares(who);
                if have > 0 {
                    let s = (next() as i128 % have) + 1;
                    if let Ok(Ok(out)) = t.p().try_withdraw(who, &s) {
                        paid_out += out;
                    }
                }
            }
            3 | 4 => {
                let id = t.write((next() % 3_000 + 1) as i128 * U, next() % 40 + 2);
                if let Ok(Ok(_)) = t.p().try_cash_now(&t.ada, &id, &0) {
                    let h = t.p().held(&id).unwrap();
                    earned += h.face - h.cost;
                    cheques.push(id);
                }
            }
            5 => {
                let _ = t
                    .p()
                    .try_park(&t.guardian, &((next() % 3_000 + 1) as i128 * U));
            }
            6 => {
                if next() % 4 == 0 {
                    t.v().set_status(&((next() % 5) as u32));
                }
                let _ = t
                    .p()
                    .try_unpark(&t.guardian, &((next() % 3_000 + 1) as i128 * U));
            }
            _ => t.at(t.now() + next() % (6 * DAY)),
        }
        t.fits("random step");
        t.fresh();
        t.p().settle_due(&20);
        t.fits("settle after step");
        let s = t.p().state();
        assert_eq!(
            s.cash,
            t.bal(&t.pool),
            "step {step}: cash book != tokens held"
        );
        assert_eq!(
            s.venue_value,
            t.bal(&t.venue),
            "step {step}: venue book != tokens parked"
        );
        assert!(
            paid_out <= paid_in + earned,
            "step {step}: paid out more than in plus earned"
        );
        if last.total_shares > 0 && s.total_shares > 0 {
            // price_now >= price_before, allowing 2 units of rounding in value
            assert!(
                (s.value + 2) * last.total_shares >= last.value * s.total_shares,
                "step {step}: share price fell"
            );
        }
        last = s;
    }
    // Wind down: settle everything, everyone withdraws, nothing is left but rounding dust.
    t.v().set_status(&0);
    t.at(t.now() + 200 * DAY);
    loop {
        t.fresh();
        if t.p().settle_due(&20) == 0 {
            break;
        }
    }
    t.fresh();
    t.p().unpark(&t.guardian, &i128::MAX);
    for who in &savers {
        t.fresh();
        let have = t.p().shares(who);
        if have > 0 {
            paid_out += t.p().withdraw(who, &have);
        }
    }
    assert!(paid_out <= paid_in + earned);
    assert!(t.bal(&t.pool) < 100, "dust left: {}", t.bal(&t.pool));
    let _ = (&t.bob, &cheques);
}
