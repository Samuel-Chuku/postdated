//! The Cash now pool: pays the quoted price, earns the discount for savers,
//! values cheques fairly between savers, and only parks spare cash in a healthy venue.

mod common;
use common::*;
use postdated_pool::PoolError;

fn funded(w: &World, amount: i128) {
    w.pool().deposit(&w.saver, &amount);
}

#[test]
fn quote_matches_the_spec_test_vector() {
    let w = world();
    funded(&w, 10_000 * U);
    let id = w.write(FACE, 30);
    let q = w.pool().quote(&id);
    assert_eq!((q.face, q.price, q.fee), (FACE, PRICE, FEE));
}

#[test]
fn cash_now_pays_the_holder_the_price_and_the_treasury_the_fee() {
    let w = world();
    funded(&w, 10_000 * U);
    let id = w.write(FACE, 30);
    let paid = w.pool().cash_now(&w.ada, &id, &PRICE);
    assert_eq!(paid, PRICE);
    assert_eq!(w.bal(&w.ada), PRICE);
    assert_eq!(w.bal(&w.treasury), FEE);
    assert_eq!(w.cheque().get(&id).holder, w.pool_id);
    assert_eq!(w.bal(&w.pool_id), 10_000 * U - PRICE - FEE);
}

#[test]
fn only_the_holder_can_cash_a_cheque() {
    let w = world();
    funded(&w, 10_000 * U);
    let id = w.write(FACE, 30);
    assert_err!(
        w.pool().try_cash_now(&w.stranger, &id, &0),
        PoolError::NotHolder
    );
    assert_err!(
        w.pool().try_cash_now(&w.payer, &id, &0),
        PoolError::NotHolder
    );
    assert_eq!(w.cheque().get(&id).holder, w.ada);
    assert_eq!(w.bal(&w.pool_id), 10_000 * U);
}

#[test]
fn cash_now_respects_min_out() {
    let w = world();
    funded(&w, 10_000 * U);
    let id = w.write(FACE, 30);
    assert_err!(
        w.pool().try_cash_now(&w.ada, &id, &(PRICE + 1)),
        PoolError::BelowMinOut
    );
}

#[test]
fn cash_now_refuses_a_cheque_too_close_to_its_date() {
    let w = world();
    funded(&w, 10_000 * U);
    let id = w.write(FACE, 30);
    w.at(T0 + 30 * DAY - DAY / 2);
    assert_err!(
        w.pool().try_cash_now(&w.ada, &id, &0),
        PoolError::TooCloseToDue
    );
}

#[test]
fn cash_now_refuses_when_the_pool_cannot_pay() {
    let w = world();
    funded(&w, 1_000 * U);
    let id = w.write(FACE, 30);
    assert_err!(
        w.pool().try_cash_now(&w.ada, &id, &0),
        PoolError::InsufficientLiquidity
    );
    assert_eq!(w.cheque().get(&id).holder, w.ada);
}

#[test]
fn cash_now_refuses_a_cheque_above_the_size_limit() {
    let w = world();
    funded(&w, 50_000 * U);
    let id = w.write(10_000 * U + 1, 30);
    assert_err!(
        w.pool().try_cash_now(&w.ada, &id, &0),
        PoolError::ChequeTooLarge
    );
}

#[test]
fn settled_cheque_pays_savers_the_discount_less_fee() {
    let w = world();
    funded(&w, 10_000 * U);
    let id = w.write(FACE, 30);
    w.pool().cash_now(&w.ada, &id, &PRICE);
    w.at(T0 + 30 * DAY);
    assert_eq!(w.pool().settle_due(&5), 1);
    let shares = 10_000 * U; // first deposit mints 1:1
    let out = w.pool().withdraw(&w.saver, &shares);
    assert_eq!(out, 10_000 * U + SAVER_GAIN);
}

/// A saver who deposits half-way through a cheque's life must not take half of its whole gain.
#[test]
fn late_depositor_does_not_capture_earlier_accrual() {
    let w = world();
    funded(&w, 10_000 * U);
    let id = w.write(FACE, 30);
    w.pool().cash_now(&w.ada, &id, &PRICE);
    w.at(T0 + 15 * DAY);
    let late_shares = w.pool().deposit(&w.late, &(10_000 * U));
    w.at(T0 + 30 * DAY);
    w.pool().settle_due(&5);
    let late_gain = w.pool().withdraw(&w.late, &late_shares) - 10_000 * U;
    let saver_gain = w.pool().withdraw(&w.saver, &(10_000 * U)) - 10_000 * U;
    assert!(
        late_gain < 30_000_000,
        "late saver took {late_gain}, more than its share of the second half"
    );
    assert!(
        saver_gain > 75_000_000,
        "early saver kept only {saver_gain}"
    );
    assert!(late_gain + saver_gain <= SAVER_GAIN);
}

#[test]
fn deposit_then_withdraw_with_no_activity_returns_the_same_amount() {
    let w = world();
    let shares = w.pool().deposit(&w.saver, &(1_234 * U));
    assert_eq!(w.pool().withdraw(&w.saver, &shares), 1_234 * U);
    assert_err!(
        w.pool().try_withdraw(&w.saver, &1),
        PoolError::InsufficientShares
    );
}

/// The try page's second refusal: the guardian can't park cash in a venue that is on ice.
#[test]
fn parking_in_a_venue_that_is_on_ice_is_refused() {
    let w = world();
    funded(&w, 10_000 * U);
    w.pool().park(&w.guardian, &(4_000 * U));
    w.venue().set_status(&3);
    assert_err!(
        w.pool().try_park(&w.guardian, &U),
        PoolError::VenueNotActive
    );
}

#[test]
fn only_the_guardian_parks() {
    let w = world();
    funded(&w, 10_000 * U);
    assert_err!(w.pool().try_park(&w.stranger, &U), PoolError::NotGuardian);
    assert_err!(w.pool().try_park(&w.admin, &U), PoolError::NotGuardian);
}

#[test]
fn parking_is_capped_at_the_venue_share() {
    let w = world();
    funded(&w, 10_000 * U);
    w.pool().park(&w.guardian, &(5_000 * U));
    assert_err!(
        w.pool().try_park(&w.guardian, &1),
        PoolError::VenueCapExceeded
    );
}

#[test]
fn anyone_can_pull_cash_out_of_an_unhealthy_venue_but_not_a_healthy_one() {
    let w = world();
    funded(&w, 10_000 * U);
    w.pool().park(&w.guardian, &(4_000 * U));
    assert_err!(
        w.pool().try_unpark(&w.stranger, &U),
        PoolError::VenueHealthy
    );
    w.venue().set_status(&3);
    w.pool().unpark(&w.stranger, &(4_000 * U));
    assert_eq!(w.bal(&w.pool_id), 10_000 * U);
}

#[test]
fn withdraw_pulls_from_the_venue_when_cash_is_short() {
    let w = world();
    funded(&w, 10_000 * U);
    w.pool().park(&w.guardian, &(5_000 * U));
    assert_eq!(w.pool().withdraw(&w.saver, &(10_000 * U)), 10_000 * U);
}

#[test]
fn pause_stops_deposits_and_cash_outs_but_never_withdrawals() {
    let w = world();
    funded(&w, 10_000 * U);
    let id = w.write(FACE, 30);
    w.pool().set_paused(&true);
    assert_err!(w.pool().try_deposit(&w.late, &U), PoolError::Paused);
    assert_err!(w.pool().try_cash_now(&w.ada, &id, &0), PoolError::Paused);
    assert_eq!(w.pool().withdraw(&w.saver, &(10_000 * U)), 10_000 * U);
}

#[test]
fn a_rate_change_does_not_touch_cheques_already_bought() {
    let w = world();
    funded(&w, 10_000 * U);
    let id = w.write(FACE, 30);
    w.pool().cash_now(&w.ada, &id, &PRICE);
    w.pool().set_rate(&1400);
    w.at(T0 + 30 * DAY);
    w.pool().settle_due(&5);
    assert_eq!(
        w.pool().withdraw(&w.saver, &(10_000 * U)),
        10_000 * U + SAVER_GAIN
    );
}

#[test]
fn parameters_stay_inside_their_bounds() {
    let w = world();
    assert_err!(w.pool().try_set_rate(&2501), PoolError::ParamOutOfRange);
    assert_err!(w.pool().try_set_fee(&2001), PoolError::ParamOutOfRange);
}

#[test]
fn admin_actions_need_the_admin() {
    let w = world();
    w.env.set_auths(&[]);
    assert!(w.pool().try_set_rate(&800).is_err());
    assert!(w.pool().try_set_paused(&true).is_err());
    assert!(w.pool().try_set_guardian(&w.stranger).is_err());
}
