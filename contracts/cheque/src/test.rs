//! Cheque unit tests: each named for the attack it refuses. A valid call, then the same call
//! changed one thing at a time (amount, signer, id, one second early or late, recipient).
extern crate std;

use super::*;
use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::{
        storage::Persistent as _, Address as _, Events as _, Ledger as _, MockAuth, MockAuthInvoke,
    },
    token::{StellarAssetClient, TokenClient},
    Address, Env, Event as _, IntoVal, String,
};

const U: i128 = 10_000_000;
const DAY: u64 = 86_400;
const T0: u64 = 1_000_000;
const MAX_TTL: u32 = 3_110_400;

struct T {
    env: Env,
    id: Address,
    usdc: Address,
    payer: Address,
    ada: Address,
    bob: Address,
    eve: Address,
}

fn setup_with(day: u64) -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    env.ledger().set_max_entry_ttl(MAX_TTL);
    let admin = Address::generate(&env);
    let usdc = env.register_stellar_asset_contract_v2(admin).address();
    let id = env.register(Cheques, (usdc.clone(), day, 1u32, 180u32));
    let (payer, ada, bob, eve) = (
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    );
    let mint = StellarAssetClient::new(&env, &usdc);
    mint.mint(&payer, &(1_000_000 * U));
    mint.mint(&eve, &(1_000_000 * U));
    T {
        env,
        id,
        usdc,
        payer,
        ada,
        bob,
        eve,
    }
}

fn setup() -> T {
    setup_with(DAY)
}

impl T {
    fn c(&self) -> ChequesClient<'_> {
        ChequesClient::new(&self.env, &self.id)
    }
    fn bal(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.usdc).balance(who)
    }
    fn memo(&self) -> String {
        String::from_str(&self.env, "rent, January")
    }
    fn at(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }
    fn write(&self, amount: i128, days: u64) -> u64 {
        self.c().write(
            &self.payer,
            &self.ada,
            &amount,
            &(T0 + days * DAY),
            &self.memo(),
        )
    }
    fn due(&self, days: u64) -> u64 {
        T0 + days * DAY
    }
    /// Turn off the blanket auth mock: only the auths given afterwards count.
    fn no_auths(&self) {
        self.env.set_auths(&[]);
    }
    fn signs(
        &self,
        who: &Address,
        fn_name: &'static str,
        args: soroban_sdk::Vec<soroban_sdk::Val>,
    ) {
        self.env.mock_auths(&[MockAuth {
            address: who,
            invoke: &MockAuthInvoke {
                contract: &self.id,
                fn_name,
                args,
                sub_invokes: &[],
            },
        }]);
    }
    fn ttl(&self, id: u64) -> u32 {
        self.env.as_contract(&self.id, || {
            self.env.storage().persistent().get_ttl(&Key::Cheque(id))
        })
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

// ---------- write ----------

#[test]
fn write_moves_exactly_the_amount_no_more_no_less() {
    let t = setup();
    let before = t.bal(&t.payer);
    t.write(1_234 * U + 7, 30);
    assert_eq!(t.bal(&t.payer), before - 1_234 * U - 7);
    assert_eq!(t.bal(&t.id), 1_234 * U + 7);
}

#[test]
fn write_of_one_stroop_is_locked_like_any_other() {
    let t = setup();
    let id = t.write(1, 30);
    assert_eq!(t.bal(&t.id), 1);
    assert_eq!(t.c().get(&id).amount, 1);
}

#[test]
fn write_of_zero_is_refused() {
    let t = setup();
    assert_err!(
        t.c().try_write(&t.payer, &t.ada, &0, &t.due(30), &t.memo()),
        ChequeError::InvalidAmount
    );
}

#[test]
fn write_of_a_negative_amount_cannot_pull_money_from_the_contract() {
    let t = setup();
    t.write(10 * U, 30);
    assert_err!(
        t.c()
            .try_write(&t.payer, &t.ada, &-U, &t.due(30), &t.memo()),
        ChequeError::InvalidAmount
    );
    assert_err!(
        t.c()
            .try_write(&t.payer, &t.ada, &i128::MIN, &t.due(30), &t.memo()),
        ChequeError::InvalidAmount
    );
    assert_eq!(t.bal(&t.id), 10 * U);
}

#[test]
fn write_more_than_the_payer_holds_creates_nothing() {
    let t = setup();
    let poor = Address::generate(&t.env);
    assert!(t
        .c()
        .try_write(&poor, &t.ada, &U, &t.due(30), &t.memo())
        .is_err());
    assert_eq!(t.bal(&t.id), 0);
    assert_err!(t.c().try_get(&1), ChequeError::NotFound);
}

#[test]
fn a_failed_write_does_not_use_up_an_id() {
    let t = setup();
    let poor = Address::generate(&t.env);
    let _ = t.c().try_write(&poor, &t.ada, &U, &t.due(30), &t.memo());
    let _ = t.c().try_write(&t.payer, &t.ada, &0, &t.due(30), &t.memo());
    assert_eq!(t.write(U, 30), 1);
}

#[test]
fn write_due_exactly_at_the_minimum_lead_is_allowed() {
    let t = setup();
    t.c().write(&t.payer, &t.ada, &U, &(T0 + DAY), &t.memo());
}

#[test]
fn write_due_one_second_inside_the_minimum_lead_is_refused() {
    let t = setup();
    assert_err!(
        t.c()
            .try_write(&t.payer, &t.ada, &U, &(T0 + DAY - 1), &t.memo()),
        ChequeError::DueTooSoon
    );
}

#[test]
fn a_two_day_lead_refuses_a_cheque_due_in_one_day_so_the_lead_is_counted_in_days() {
    let t = setup();
    let id = t.env.register(Cheques, (t.usdc.clone(), DAY, 2u32, 180u32));
    let c = ChequesClient::new(&t.env, &id);
    assert_err!(
        c.try_write(&t.payer, &t.ada, &U, &(T0 + 2 * DAY - 1), &t.memo()),
        ChequeError::DueTooSoon
    );
    c.write(&t.payer, &t.ada, &U, &(T0 + 2 * DAY), &t.memo());
}

#[test]
fn write_due_now_is_refused_so_a_cheque_is_never_instantly_payable() {
    let t = setup();
    assert_err!(
        t.c().try_write(&t.payer, &t.ada, &U, &T0, &t.memo()),
        ChequeError::DueTooSoon
    );
}

#[test]
fn write_due_in_the_past_is_refused() {
    let t = setup();
    assert_err!(
        t.c().try_write(&t.payer, &t.ada, &U, &0, &t.memo()),
        ChequeError::DueTooSoon
    );
}

#[test]
fn write_due_exactly_at_the_maximum_term_is_allowed() {
    let t = setup();
    t.c()
        .write(&t.payer, &t.ada, &U, &(T0 + 180 * DAY), &t.memo());
}

#[test]
fn write_due_one_second_past_the_maximum_term_is_refused() {
    let t = setup();
    assert_err!(
        t.c()
            .try_write(&t.payer, &t.ada, &U, &(T0 + 180 * DAY + 1), &t.memo()),
        ChequeError::DueTooFar
    );
}

#[test]
fn write_due_at_the_end_of_time_is_refused_without_overflow() {
    let t = setup();
    assert_err!(
        t.c().try_write(&t.payer, &t.ada, &U, &u64::MAX, &t.memo()),
        ChequeError::DueTooFar
    );
}

#[test]
fn write_late_in_time_does_not_overflow_the_window() {
    let t = setup();
    t.at(u64::MAX - DAY / 2);
    assert_err!(
        t.c().try_write(&t.payer, &t.ada, &U, &u64::MAX, &t.memo()),
        ChequeError::DueTooSoon
    );
}

#[test]
fn write_to_the_cheque_contract_itself_is_refused() {
    let t = setup();
    assert_err!(
        t.c().try_write(&t.payer, &t.id, &U, &t.due(30), &t.memo()),
        ChequeError::InvalidRecipient
    );
    assert_eq!(t.bal(&t.id), 0);
}

#[test]
fn write_without_the_payers_signature_is_refused() {
    let t = setup();
    t.no_auths();
    assert!(t
        .c()
        .try_write(&t.payer, &t.ada, &U, &t.due(30), &t.memo())
        .is_err());
    assert_eq!(t.bal(&t.id), 0);
}

#[test]
fn write_signed_by_someone_else_cannot_spend_the_payers_money() {
    let t = setup();
    let before = t.bal(&t.payer);
    t.no_auths();
    t.signs(
        &t.eve,
        "write",
        (&t.payer, &t.eve, U, t.due(30), t.memo()).into_val(&t.env),
    );
    assert!(t
        .c()
        .try_write(&t.payer, &t.eve, &U, &t.due(30), &t.memo())
        .is_err());
    assert_eq!(t.bal(&t.payer), before);
}

#[test]
fn write_records_payer_holder_amount_due_and_memo() {
    let t = setup();
    let id = t.write(42 * U, 7);
    assert_eq!(
        t.c().get(&id),
        Cheque {
            id,
            payer: t.payer.clone(),
            holder: t.ada.clone(),
            amount: 42 * U,
            due: t.due(7),
            status: Status::Open,
            memo: t.memo()
        }
    );
}

#[test]
fn ids_increase_by_one_and_are_never_reused() {
    let t = setup();
    for want in 1..=20u64 {
        assert_eq!(t.write(U, 10), want);
    }
    t.c().release(&3, &t.ada);
    assert_eq!(t.write(U, 10), 21);
}

#[test]
fn write_emits_written_with_the_terms() {
    let t = setup();
    let id = t.write(5 * U, 10);
    let want = Written {
        id,
        payer: t.payer.clone(),
        holder: t.ada.clone(),
        amount: 5 * U,
        due: t.due(10),
    };
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.id),
        [want.to_xdr(&t.env, &t.id)]
    );
}

#[test]
fn write_keeps_the_cheque_alive_past_its_due_date() {
    let t = setup();
    let id = t.write(U, 30);
    let need = ((30 * DAY + 30 * DAY) / 5) as u32;
    assert!(t.ttl(id) >= need - 1, "ttl {} < {}", t.ttl(id), need);
}

#[test]
fn a_cheque_at_the_maximum_term_gets_the_longest_ttl_the_network_allows() {
    let t = setup();
    let id = t.write(U, 180);
    assert!(t.ttl(id) >= MAX_TTL - 1);
}

#[test]
fn payer_writing_to_themselves_still_locks_the_money() {
    let t = setup();
    let before = t.bal(&t.payer);
    let id = t.c().write(&t.payer, &t.payer, &U, &t.due(5), &t.memo());
    assert_eq!(t.bal(&t.payer), before - U);
    assert_err!(t.c().try_settle(&id), ChequeError::NotDue);
}

// ---------- transfer ----------

#[test]
fn transfer_by_the_holder_changes_the_holder_and_moves_no_money() {
    let t = setup();
    let id = t.write(9 * U, 30);
    t.c().transfer(&id, &t.ada, &t.bob);
    assert_eq!(t.c().get(&id).holder, t.bob);
    assert_eq!(t.bal(&t.id), 9 * U);
    assert_eq!(t.bal(&t.ada), 0);
    assert_eq!(t.bal(&t.bob), 0);
}

#[test]
fn transfer_naming_the_holder_without_their_signature_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    t.no_auths();
    t.signs(&t.eve, "transfer", (id, &t.ada, &t.eve).into_val(&t.env));
    assert!(t.c().try_transfer(&id, &t.ada, &t.eve).is_err());
    t.env.mock_all_auths();
    assert_eq!(t.c().get(&id).holder, t.ada);
}

#[test]
fn transfer_with_no_signature_at_all_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    t.no_auths();
    assert!(t.c().try_transfer(&id, &t.ada, &t.bob).is_err());
}

#[test]
fn transfer_from_a_stranger_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    assert_err!(
        t.c().try_transfer(&id, &t.eve, &t.eve),
        ChequeError::NotHolder
    );
}

#[test]
fn transfer_by_the_payer_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    assert_err!(
        t.c().try_transfer(&id, &t.payer, &t.payer),
        ChequeError::NotHolder
    );
}

#[test]
fn the_previous_holder_cannot_sell_a_cheque_twice() {
    let t = setup();
    let id = t.write(U, 30);
    t.c().transfer(&id, &t.ada, &t.bob);
    assert_err!(
        t.c().try_transfer(&id, &t.ada, &t.eve),
        ChequeError::NotHolder
    );
    assert_eq!(t.c().get(&id).holder, t.bob);
}

#[test]
fn transfer_of_an_unknown_cheque_is_not_found() {
    let t = setup();
    assert_err!(
        t.c().try_transfer(&7, &t.ada, &t.bob),
        ChequeError::NotFound
    );
}

#[test]
fn transfer_one_second_before_due_is_allowed() {
    let t = setup();
    let id = t.write(U, 30);
    t.at(t.due(30) - 1);
    t.c().transfer(&id, &t.ada, &t.bob);
}

#[test]
fn transfer_at_the_due_second_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    t.at(t.due(30));
    assert_err!(
        t.c().try_transfer(&id, &t.ada, &t.bob),
        ChequeError::PastDue
    );
}

#[test]
fn transfer_to_the_cheque_contract_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    assert_err!(
        t.c().try_transfer(&id, &t.ada, &t.id),
        ChequeError::InvalidRecipient
    );
}

#[test]
fn transfer_of_a_settled_cheque_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    t.at(t.due(30));
    t.c().settle(&id);
    assert_err!(
        t.c().try_transfer(&id, &t.ada, &t.bob),
        ChequeError::NotOpen
    );
}

#[test]
fn transfer_of_a_released_cheque_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    t.c().release(&id, &t.ada);
    assert_err!(
        t.c().try_transfer(&id, &t.ada, &t.bob),
        ChequeError::NotOpen
    );
}

#[test]
fn transfer_emits_transferred() {
    let t = setup();
    let id = t.write(U, 30);
    t.c().transfer(&id, &t.ada, &t.bob);
    let want = Transferred {
        id,
        from: t.ada.clone(),
        to: t.bob.clone(),
    };
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.id),
        [want.to_xdr(&t.env, &t.id)]
    );
}

#[test]
fn transfer_refreshes_the_cheque_ttl() {
    let t = setup();
    let id = t.write(U, 30);
    let first = t.ttl(id);
    t.env
        .ledger()
        .set_sequence_number(t.env.ledger().sequence() + 100_000);
    t.at(T0 + DAY);
    t.c().transfer(&id, &t.ada, &t.bob);
    assert!(t.ttl(id) + 100_000 > first);
}

// ---------- settle ----------

#[test]
fn settle_one_second_before_due_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    t.at(t.due(30) - 1);
    assert_err!(t.c().try_settle(&id), ChequeError::NotDue);
    assert_eq!(t.bal(&t.id), U);
}

#[test]
fn settle_at_the_due_second_pays() {
    let t = setup();
    let id = t.write(3 * U, 30);
    t.at(t.due(30));
    t.c().settle(&id);
    assert_eq!(t.bal(&t.ada), 3 * U);
    assert_eq!(t.c().get(&id).status, Status::Settled);
}

#[test]
fn settle_long_after_due_still_pays_the_holder() {
    let t = setup();
    let id = t.write(3 * U, 30);
    t.at(t.due(30) + 400 * DAY);
    t.c().settle(&id);
    assert_eq!(t.bal(&t.ada), 3 * U);
}

#[test]
fn settle_needs_no_signature_so_nobody_can_block_payment() {
    let t = setup();
    let id = t.write(U, 30);
    t.at(t.due(30));
    t.no_auths();
    t.c().settle(&id);
    assert_eq!(t.bal(&t.ada), U);
}

#[test]
fn settle_called_by_a_stranger_pays_the_holder_not_the_caller() {
    let t = setup();
    let id = t.write(U, 30);
    let eve_before = t.bal(&t.eve);
    t.at(t.due(30));
    t.c().settle(&id);
    assert_eq!(t.bal(&t.eve), eve_before);
    assert_eq!(t.bal(&t.ada), U);
}

#[test]
fn settle_pays_the_buyer_not_the_original_receiver() {
    let t = setup();
    let id = t.write(U, 30);
    t.c().transfer(&id, &t.ada, &t.bob);
    t.at(t.due(30));
    t.c().settle(&id);
    assert_eq!((t.bal(&t.ada), t.bal(&t.bob)), (0, U));
}

#[test]
fn settle_twice_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    t.at(t.due(30));
    t.c().settle(&id);
    assert_err!(t.c().try_settle(&id), ChequeError::NotOpen);
    assert_eq!(t.bal(&t.ada), U);
}

#[test]
fn settle_of_a_released_cheque_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    t.c().release(&id, &t.ada);
    t.at(t.due(30));
    assert_err!(t.c().try_settle(&id), ChequeError::NotOpen);
    assert_eq!(t.bal(&t.ada), 0);
}

#[test]
fn settle_of_an_unknown_cheque_is_not_found() {
    let t = setup();
    assert_err!(t.c().try_settle(&0), ChequeError::NotFound);
    assert_err!(t.c().try_settle(&u64::MAX), ChequeError::NotFound);
}

#[test]
fn settle_pays_one_cheque_and_leaves_the_others_locked() {
    let t = setup();
    let a = t.write(2 * U, 10);
    t.write(3 * U, 20);
    t.write(5 * U, 30);
    t.at(t.due(10));
    t.c().settle(&a);
    assert_eq!(t.bal(&t.id), 8 * U);
    assert_eq!(t.bal(&t.ada), 2 * U);
}

#[test]
fn settle_emits_settled() {
    let t = setup();
    let id = t.write(U, 30);
    t.at(t.due(30));
    t.c().settle(&id);
    let want = Settled {
        id,
        holder: t.ada.clone(),
        amount: U,
    };
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.id),
        [want.to_xdr(&t.env, &t.id)]
    );
}

// ---------- release ----------

#[test]
fn release_by_the_holder_returns_the_money_to_the_payer() {
    let t = setup();
    let before = t.bal(&t.payer);
    let id = t.write(6 * U, 30);
    t.c().release(&id, &t.ada);
    assert_eq!(t.bal(&t.payer), before);
    assert_eq!(t.bal(&t.ada), 0);
    assert_eq!(t.bal(&t.id), 0);
}

#[test]
fn payer_signing_a_release_is_still_refused() {
    let t = setup();
    let id = t.write(U, 30);
    t.no_auths();
    t.signs(&t.payer, "release", (id, &t.payer).into_val(&t.env));
    assert_err!(t.c().try_release(&id, &t.payer), ChequeError::NotHolder);
    assert_eq!(t.bal(&t.id), U);
}

#[test]
fn release_naming_the_holder_without_their_signature_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    t.no_auths();
    t.signs(&t.payer, "release", (id, &t.ada).into_val(&t.env));
    assert!(t.c().try_release(&id, &t.ada).is_err());
    assert_eq!(t.bal(&t.id), U);
}

#[test]
fn release_by_a_stranger_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    assert_err!(t.c().try_release(&id, &t.eve), ChequeError::NotHolder);
}

#[test]
fn the_previous_holder_cannot_release_a_sold_cheque() {
    let t = setup();
    let id = t.write(U, 30);
    t.c().transfer(&id, &t.ada, &t.bob);
    assert_err!(t.c().try_release(&id, &t.ada), ChequeError::NotHolder);
}

#[test]
fn release_after_a_sale_still_returns_money_to_the_original_payer() {
    let t = setup();
    let before = t.bal(&t.payer);
    let id = t.write(U, 30);
    t.c().transfer(&id, &t.ada, &t.bob);
    t.c().release(&id, &t.bob);
    assert_eq!(t.bal(&t.payer), before);
    assert_eq!(t.bal(&t.bob), 0);
}

#[test]
fn release_one_second_before_due_is_allowed() {
    let t = setup();
    let id = t.write(U, 30);
    t.at(t.due(30) - 1);
    t.c().release(&id, &t.ada);
}

#[test]
fn release_at_the_due_second_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    t.at(t.due(30));
    assert_err!(t.c().try_release(&id, &t.ada), ChequeError::PastDue);
}

#[test]
fn release_twice_is_refused() {
    let t = setup();
    let before = t.bal(&t.payer);
    let id = t.write(U, 30);
    t.c().release(&id, &t.ada);
    assert_err!(t.c().try_release(&id, &t.ada), ChequeError::NotOpen);
    assert_eq!(t.bal(&t.payer), before);
}

#[test]
fn release_of_a_settled_cheque_is_refused() {
    let t = setup();
    let id = t.write(U, 30);
    t.at(t.due(30));
    t.c().settle(&id);
    assert_err!(t.c().try_release(&id, &t.ada), ChequeError::NotOpen);
}

#[test]
fn release_of_an_unknown_cheque_is_not_found() {
    let t = setup();
    assert_err!(t.c().try_release(&5, &t.ada), ChequeError::NotFound);
}

#[test]
fn release_emits_released() {
    let t = setup();
    let id = t.write(U, 30);
    t.c().release(&id, &t.ada);
    let want = Released {
        id,
        holder: t.ada.clone(),
        payer: t.payer.clone(),
        amount: U,
    };
    assert_eq!(
        t.env.events().all().filter_by_contract(&t.id),
        [want.to_xdr(&t.env, &t.id)]
    );
}

// ---------- get, constructor, ttl ----------

#[test]
fn get_of_an_unknown_cheque_is_not_found() {
    let t = setup();
    assert_err!(t.c().try_get(&0), ChequeError::NotFound);
    t.write(U, 30);
    assert_err!(t.c().try_get(&2), ChequeError::NotFound);
}

#[test]
fn the_demo_day_scales_the_lead_and_term() {
    let t = setup_with(4);
    t.c().write(&t.payer, &t.ada, &U, &(T0 + 4), &t.memo());
    t.c().write(&t.payer, &t.ada, &U, &(T0 + 720), &t.memo());
    assert_err!(
        t.c().try_write(&t.payer, &t.ada, &U, &(T0 + 3), &t.memo()),
        ChequeError::DueTooSoon
    );
    assert_err!(
        t.c()
            .try_write(&t.payer, &t.ada, &U, &(T0 + 721), &t.memo()),
        ChequeError::DueTooFar
    );
}

#[test]
fn a_demo_day_cheque_still_outlives_its_due_date_by_thirty_real_days() {
    let t = setup_with(4);
    let id = t.c().write(&t.payer, &t.ada, &U, &(T0 + 40), &t.memo());
    assert!(t.ttl(id) >= ((30 * DAY) / 5) as u32);
}

#[test]
fn ttl_covers_due_plus_thirty_days_and_never_exceeds_the_network_maximum() {
    assert_eq!(ttl_ledgers(0, 0, MAX_TTL), (30 * DAY / 5) as u32);
    assert_eq!(ttl_ledgers(0, 10 * DAY, MAX_TTL), (40 * DAY / 5) as u32);
    assert_eq!(ttl_ledgers(0, 1, MAX_TTL), (30 * DAY / 5 + 1) as u32);
    assert_eq!(ttl_ledgers(0, 300 * DAY, MAX_TTL), MAX_TTL);
    assert_eq!(ttl_ledgers(10 * DAY, 0, MAX_TTL), (30 * DAY / 5) as u32);
    assert_eq!(ttl_ledgers(0, u64::MAX, MAX_TTL), MAX_TTL);
}

#[test]
fn every_call_keeps_the_contract_instance_alive() {
    let t = setup();
    t.write(U, 30);
    let ttl = t.env.as_contract(&t.id, || {
        use soroban_sdk::testutils::storage::Instance as _;
        t.env.storage().instance().get_ttl()
    });
    assert!(ttl >= MAX_TTL - 1);
}

#[test]
fn the_cheque_only_ever_moves_the_asset_fixed_at_deploy() {
    let t = setup();
    let admin = Address::generate(&t.env);
    let other = t.env.register_stellar_asset_contract_v2(admin).address();
    StellarAssetClient::new(&t.env, &other).mint(&t.payer, &(50 * U));
    let id = t.write(U, 30);
    t.at(t.due(30));
    t.c().settle(&id);
    assert_eq!(TokenClient::new(&t.env, &other).balance(&t.payer), 50 * U);
    assert_eq!(TokenClient::new(&t.env, &other).balance(&t.id), 0);
}

// ---------- a token that tries to re-enter ----------

/// A hostile token: when it pays out of the cheque contract, it tries to settle the same
/// cheque again from inside the transfer, and records whether that worked.
#[contract]
pub struct ReenteringToken;

#[contractimpl]
impl ReenteringToken {
    pub fn arm(env: Env, cheque: Address, id: u64) {
        env.storage()
            .instance()
            .set(&symbol_short!("cheque"), &cheque);
        env.storage().instance().set(&symbol_short!("id"), &id);
    }
    pub fn balance(env: Env, who: Address) -> i128 {
        env.storage().persistent().get(&who).unwrap_or(0)
    }
    pub fn mint(env: Env, to: Address, amount: i128) {
        let b = Self::balance(env.clone(), to.clone());
        env.storage().persistent().set(&to, &(b + amount));
    }
    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
        let fb = Self::balance(env.clone(), from.clone());
        assert!(fb >= amount, "insufficient");
        env.storage().persistent().set(&from, &(fb - amount));
        Self::mint(env.clone(), to, amount);
        let cheque: Option<Address> = env.storage().instance().get(&symbol_short!("cheque"));
        if let Some(cheque) = cheque {
            if from == cheque {
                let id: u64 = env.storage().instance().get(&symbol_short!("id")).unwrap();
                let again = ChequesClient::new(&env, &cheque).try_settle(&id);
                env.storage()
                    .instance()
                    .set(&symbol_short!("reentered"), &again.is_ok());
            }
        }
    }
    pub fn reentered(env: Env) -> Option<bool> {
        env.storage().instance().get(&symbol_short!("reentered"))
    }
}

#[test]
fn a_token_that_re_enters_settle_cannot_pay_twice() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    let tok_id = env.register(ReenteringToken, ());
    let tok = ReenteringTokenClient::new(&env, &tok_id);
    let cheque_id = env.register(Cheques, (tok_id.clone(), DAY, 1u32, 180u32));
    let c = ChequesClient::new(&env, &cheque_id);
    let (payer, ada) = (Address::generate(&env), Address::generate(&env));
    tok.mint(&payer, &(10 * U));
    let id = c.write(
        &payer,
        &ada,
        &(4 * U),
        &(T0 + 10 * DAY),
        &String::from_str(&env, ""),
    );
    tok.mint(&cheque_id, &(100 * U)); // extra money a double payment could steal
    tok.arm(&cheque_id, &id);
    env.ledger().set_timestamp(T0 + 10 * DAY);
    let _ = c.try_settle(&id);
    assert_ne!(tok.reentered(), Some(true), "re-entry must never succeed");
    assert!(tok.balance(&ada) <= 4 * U, "holder was paid twice");
    assert!(tok.balance(&cheque_id) >= 100 * U);
}

#[test]
fn a_call_renews_the_contract_once_under_30_days_are_left() {
    use soroban_sdk::testutils::storage::Instance as _;
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    env.ledger().set_max_entry_ttl(MAX_TTL);
    env.ledger().set_min_persistent_entry_ttl(MAX_TTL);
    let usdc = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let id = env.register(Cheques, (usdc.clone(), DAY, 1u32, 180u32));
    let (payer, ada) = (Address::generate(&env), Address::generate(&env));
    StellarAssetClient::new(&env, &usdc).mint(&payer, &(10 * U));
    let ttl = || env.as_contract(&id, || env.storage().instance().get_ttl());
    let seq = env.ledger().sequence();
    env.ledger()
        .set_sequence_number(seq + ttl() - (30 * 17_280 - 1));
    assert_eq!(ttl(), 30 * 17_280 - 1);
    ChequesClient::new(&env, &id).write(
        &payer,
        &ada,
        &U,
        &(T0 + 10 * DAY),
        &String::from_str(&env, ""),
    );
    assert!(ttl() >= MAX_TTL - 1, "ttl {}", ttl());
}
