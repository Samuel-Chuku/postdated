//! Mock venue unit tests: it behaves like Blend v2 for the calls the pool makes.
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    vec, Address, Env, IntoVal,
};

const U: i128 = 10_000_000;

struct T {
    env: Env,
    id: Address,
    usdc: Address,
    user: Address,
}

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let usdc = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let id = env.register(MockVenue, (admin, usdc.clone()));
    let user = Address::generate(&env);
    StellarAssetClient::new(&env, &usdc).mint(&user, &(1_000 * U));
    T {
        env,
        id,
        usdc,
        user,
    }
}

impl T {
    fn v(&self) -> MockVenueClient<'_> {
        MockVenueClient::new(&self.env, &self.id)
    }
    fn req(&self, kind: u32, amount: i128) -> soroban_sdk::Vec<Request> {
        vec![
            &self.env,
            Request {
                request_type: kind,
                address: self.usdc.clone(),
                amount,
            },
        ]
    }
    fn submit(&self, kind: u32, amount: i128) -> Positions {
        self.v()
            .submit(&self.user, &self.user, &self.user, &self.req(kind, amount))
    }
    fn bal(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.usdc).balance(who)
    }
}

#[test]
fn supply_moves_tokens_in_and_records_btokens_one_to_one() {
    let t = setup();
    let p = t.submit(0, 100 * U);
    assert_eq!(p.supply.get(0), Some(100 * U));
    assert_eq!(t.bal(&t.id), 100 * U);
    assert_eq!(t.v().get_positions(&t.user).supply.get(0), Some(100 * U));
}

#[test]
fn withdraw_returns_tokens_and_reduces_the_position() {
    let t = setup();
    t.submit(0, 100 * U);
    let p = t.submit(1, 40 * U);
    assert_eq!(p.supply.get(0), Some(60 * U));
    assert_eq!(t.bal(&t.user), 940 * U);
}

#[test]
fn withdrawing_more_than_the_position_pays_out_the_position_only() {
    let t = setup();
    t.submit(0, 100 * U);
    t.submit(1, i128::MAX);
    assert_eq!(t.bal(&t.user), 1_000 * U);
    assert_eq!(t.v().get_positions(&t.user).supply.get(0), None);
}

#[test]
fn one_account_cannot_withdraw_another_accounts_supply() {
    let t = setup();
    t.submit(0, 100 * U);
    let eve = Address::generate(&t.env);
    t.v().submit(&eve, &eve, &eve, &t.req(1, 100 * U));
    assert_eq!(t.bal(&eve), 0);
    assert_eq!(t.bal(&t.id), 100 * U);
}

#[test]
fn supply_is_refused_when_frozen_but_withdraw_still_works() {
    let t = setup();
    t.submit(0, 100 * U);
    t.v().set_status(&4);
    assert!(t
        .v()
        .try_submit(&t.user, &t.user, &t.user, &t.req(0, U))
        .is_err());
    t.submit(1, 100 * U);
    assert_eq!(t.bal(&t.user), 1_000 * U);
}

#[test]
fn supply_is_still_allowed_on_ice_as_in_blend() {
    let t = setup();
    t.v().set_status(&3);
    t.submit(0, U);
}

#[test]
fn the_status_reads_back_through_get_config() {
    let t = setup();
    assert_eq!(t.v().get_config().status, 0);
    t.v().set_status(&3);
    assert_eq!(t.v().get_config().status, 3);
}

#[test]
fn only_the_admin_sets_the_status() {
    let t = setup();
    let eve = Address::generate(&t.env);
    t.env.set_auths(&[]);
    t.env.mock_auths(&[MockAuth {
        address: &eve,
        invoke: &MockAuthInvoke {
            contract: &t.id,
            fn_name: "set_status",
            args: (3u32,).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(t.v().try_set_status(&3).is_err());
    t.env.mock_all_auths();
    assert_eq!(t.v().get_config().status, 0);
}

#[test]
fn a_status_outside_blends_range_is_refused() {
    let t = setup();
    assert!(t.v().try_set_status(&7).is_err());
}

#[test]
fn submit_without_the_owners_signature_is_refused() {
    let t = setup();
    t.env.set_auths(&[]);
    assert!(t
        .v()
        .try_submit(&t.user, &t.user, &t.user, &t.req(0, U))
        .is_err());
}

#[test]
fn a_request_in_another_asset_is_refused() {
    let t = setup();
    let other = Address::generate(&t.env);
    let r = vec![
        &t.env,
        Request {
            request_type: 0,
            address: other,
            amount: U,
        },
    ];
    assert!(t.v().try_submit(&t.user, &t.user, &t.user, &r).is_err());
}

#[test]
fn borrowing_and_other_requests_are_refused() {
    let t = setup();
    for kind in [2u32, 3, 4, 5, 9] {
        assert!(
            t.v()
                .try_submit(&t.user, &t.user, &t.user, &t.req(kind, U))
                .is_err(),
            "type {kind}"
        );
    }
}

#[test]
fn a_negative_amount_is_refused() {
    let t = setup();
    assert!(t
        .v()
        .try_submit(&t.user, &t.user, &t.user, &t.req(0, -U))
        .is_err());
}

#[test]
fn the_reserve_reports_a_b_rate_of_one() {
    let t = setup();
    t.submit(0, 7 * U);
    let r = t.v().get_reserve(&t.usdc);
    assert_eq!(
        (r.config.index, r.data.b_rate, r.data.b_supply),
        (0, 1_000_000_000_000, 7 * U)
    );
}
