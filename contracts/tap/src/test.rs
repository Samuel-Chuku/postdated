//! Tap unit tests: each named for the attack it refuses.
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger as _, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    Address, Env, Event as _, IntoVal,
};

const U: i128 = 10_000_000;
const T0: u64 = 1_000_000;
const GRANT: i128 = 2_500 * U;
const CAP: i128 = 5_000 * U;

struct T {
    env: Env,
    id: Address,
    usdc: Address,
    admin: Address,
}

fn setup(stash: i128) -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    let admin = Address::generate(&env);
    let usdc = env
        .register_stellar_asset_contract_v2(admin.clone())
        .address();
    let id = env.register(Tap, (admin.clone(), usdc.clone(), GRANT, CAP));
    StellarAssetClient::new(&env, &usdc).mint(&id, &stash);
    T {
        env,
        id,
        usdc,
        admin,
    }
}

impl T {
    fn tap(&self) -> TapClient<'_> {
        TapClient::new(&self.env, &self.id)
    }
    fn bal(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.usdc).balance(who)
    }
    fn someone(&self) -> Address {
        Address::generate(&self.env)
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

#[test]
fn claim_pays_exactly_the_grant() {
    let t = setup(100_000 * U);
    let a = t.someone();
    assert_eq!(t.tap().claim(&a), GRANT);
    assert_eq!(t.bal(&a), GRANT);
    assert_eq!(t.bal(&t.id), 100_000 * U - GRANT);
}

#[test]
fn claiming_twice_is_refused_and_pays_nothing_more() {
    let t = setup(100_000 * U);
    let a = t.someone();
    t.tap().claim(&a);
    assert_err!(t.tap().try_claim(&a), TapError::AlreadyClaimed);
    assert_eq!(t.bal(&a), GRANT);
}

#[test]
fn claiming_again_the_next_day_is_still_refused() {
    let t = setup(100_000 * U);
    let a = t.someone();
    t.tap().claim(&a);
    t.env.ledger().set_timestamp(T0 + 86_400);
    assert_err!(t.tap().try_claim(&a), TapError::AlreadyClaimed);
}

#[test]
fn claim_without_the_claimers_signature_is_refused() {
    let t = setup(100_000 * U);
    let a = t.someone();
    t.env.set_auths(&[]);
    assert!(t.tap().try_claim(&a).is_err());
    assert_eq!(t.bal(&a), 0);
}

#[test]
fn claim_signed_by_someone_else_is_refused() {
    let t = setup(100_000 * U);
    let (a, eve) = (t.someone(), t.someone());
    t.env.set_auths(&[]);
    t.env.mock_auths(&[MockAuth {
        address: &eve,
        invoke: &MockAuthInvoke {
            contract: &t.id,
            fn_name: "claim",
            args: (&a,).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(t.tap().try_claim(&a).is_err());
    t.env.mock_all_auths();
    assert!(!t.tap().has_claimed(&a));
}

#[test]
fn a_refused_claim_does_not_mark_the_account_as_claimed() {
    let t = setup(GRANT - 1);
    let a = t.someone();
    assert_err!(t.tap().try_claim(&a), TapError::Empty);
    assert!(!t.tap().has_claimed(&a));
}

#[test]
fn claim_from_a_stash_one_unit_short_is_empty() {
    let t = setup(GRANT - 1);
    assert_err!(t.tap().try_claim(&t.someone()), TapError::Empty);
    assert_eq!(t.bal(&t.id), GRANT - 1);
}

#[test]
fn claim_from_a_stash_of_exactly_one_grant_works() {
    let t = setup(GRANT);
    let a = t.someone();
    t.tap().claim(&a);
    assert_eq!(t.bal(&t.id), 0);
    assert_err!(t.tap().try_claim(&t.someone()), TapError::Empty);
}

#[test]
fn the_cap_allows_exactly_cap_over_grant_claims_a_day() {
    let t = setup(100_000 * U);
    t.tap().claim(&t.someone());
    t.tap().claim(&t.someone());
    assert_err!(t.tap().try_claim(&t.someone()), TapError::DailyCapReached);
}

#[test]
fn the_cap_counts_utc_days_not_24_hours_from_the_first_claim() {
    let t = setup(100_000 * U);
    let end_of_day = (T0 / 86_400 + 1) * 86_400 - 1;
    t.env.ledger().set_timestamp(end_of_day);
    t.tap().claim(&t.someone());
    t.tap().claim(&t.someone());
    assert_err!(t.tap().try_claim(&t.someone()), TapError::DailyCapReached);
    t.env.ledger().set_timestamp(end_of_day + 1);
    t.tap().claim(&t.someone());
}

#[test]
fn the_admin_can_lower_the_cap_to_stop_claims() {
    let t = setup(100_000 * U);
    t.tap().set_daily_cap(&0);
    assert_eq!(t.tap().daily_cap(), 0);
    assert_err!(t.tap().try_claim(&t.someone()), TapError::DailyCapReached);
}

#[test]
fn a_raised_cap_applies_to_the_same_day() {
    let t = setup(100_000 * U);
    t.tap().claim(&t.someone());
    t.tap().claim(&t.someone());
    t.tap().set_daily_cap(&(3 * GRANT));
    t.tap().claim(&t.someone());
}

#[test]
fn only_the_admin_can_change_the_cap() {
    let t = setup(100_000 * U);
    let eve = t.someone();
    t.env.set_auths(&[]);
    t.env.mock_auths(&[MockAuth {
        address: &eve,
        invoke: &MockAuthInvoke {
            contract: &t.id,
            fn_name: "set_daily_cap",
            args: (i128::MAX,).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(t.tap().try_set_daily_cap(&i128::MAX).is_err());
    t.env.mock_all_auths();
    assert_eq!(t.tap().daily_cap(), CAP);
    let _ = &t.admin;
}

#[test]
fn claim_emits_claimed() {
    let t = setup(100_000 * U);
    let a = t.someone();
    t.tap().claim(&a);
    let want = Claimed {
        to: a.clone(),
        amount: GRANT,
    };
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.id),
        [want.to_xdr(&t.env, &t.id)]
    );
}

#[test]
fn grant_and_cap_are_readable_for_the_try_page() {
    let t = setup(0);
    assert_eq!((t.tap().grant(), t.tap().daily_cap()), (GRANT, CAP));
}

#[test]
fn claims_at_different_times_of_one_day_share_the_cap() {
    let t = setup(100_000 * U);
    t.tap().claim(&t.someone());
    t.env.ledger().set_timestamp(T0 + 1);
    t.tap().claim(&t.someone());
    t.env.ledger().set_timestamp(T0 + 3_600);
    assert_err!(t.tap().try_claim(&t.someone()), TapError::DailyCapReached);
}

#[test]
fn has_claimed_is_true_only_for_the_account_that_claimed() {
    let t = setup(100_000 * U);
    let (a, b) = (t.someone(), t.someone());
    t.tap().claim(&a);
    assert!(t.tap().has_claimed(&a));
    assert!(!t.tap().has_claimed(&b));
}

#[test]
fn a_claim_is_remembered_for_60_days_and_the_days_total_for_two() {
    use soroban_sdk::testutils::storage::{Persistent as _, Temporary as _};
    let t = setup(100_000 * U);
    let a = t.someone();
    t.tap().claim(&a);
    let (claimed, day) = t.env.as_contract(&t.id, || {
        let s = t.env.storage();
        (
            s.persistent().get_ttl(&Key::Claimed(a.clone())),
            s.temporary().get_ttl(&Key::PaidOn(T0 / 86_400)),
        )
    });
    // 17,280 ledgers a day.
    assert_eq!((claimed, day), (1_036_800, 34_560));
}

#[test]
fn a_call_renews_the_tap_once_under_30_days_are_left() {
    use soroban_sdk::testutils::storage::Instance as _;
    const MAX_TTL: u32 = 3_110_400;
    let t = setup(0);
    t.env.ledger().set_max_entry_ttl(MAX_TTL);
    t.env.ledger().set_min_persistent_entry_ttl(MAX_TTL);
    let id = t
        .env
        .register(Tap, (t.admin.clone(), t.usdc.clone(), GRANT, CAP));
    let ttl = || {
        t.env
            .as_contract(&id, || t.env.storage().instance().get_ttl())
    };
    let seq = t.env.ledger().sequence();
    t.env
        .ledger()
        .set_sequence_number(seq + ttl() - (30 * 17_280 - 1));
    assert_eq!(ttl(), 30 * 17_280 - 1);
    TapClient::new(&t.env, &id).set_daily_cap(&CAP);
    assert!(ttl() >= MAX_TTL - 1, "ttl {}", ttl());
}
