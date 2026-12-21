//! The test-dollar tap: one grant per account, and a daily cap so one visitor can't drain it.

mod common;
use common::*;
use postdated_tap::TapError;
use soroban_sdk::{testutils::Address as _, Address};

#[test]
fn each_account_claims_once() {
    let w = world();
    let judge = Address::generate(&w.env);
    w.tap().claim(&judge);
    assert_eq!(w.bal(&judge), 2_500 * U);
    assert_err!(w.tap().try_claim(&judge), TapError::AlreadyClaimed);
}

#[test]
fn the_daily_cap_resets_the_next_day() {
    let w = world();
    let (a, b, c) = (
        Address::generate(&w.env),
        Address::generate(&w.env),
        Address::generate(&w.env),
    );
    w.tap().claim(&a);
    w.tap().claim(&b);
    assert_err!(w.tap().try_claim(&c), TapError::DailyCapReached);
    w.at(T0 + DAY);
    w.tap().claim(&c);
    assert_eq!(w.bal(&c), 2_500 * U);
}
