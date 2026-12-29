//! Batch unit tests: each limit at its edge and one past it, and nothing moves after a refusal.
extern crate std;

use super::*;
use postdated_cheque::{Cheques, ChequesClient, Status};
use soroban_sdk::{
    testutils::{storage::Instance as _, Address as _, Ledger as _, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    IntoVal,
};
use std::string::String as StdString;

const DAY: u64 = 86_400;
const T0: u64 = 1_000_000;
const RICH: i128 = 1_000_000 * USDC;

struct T {
    env: Env,
    id: Address,
    cheque: Address,
    usdc: Address,
    payer: Address,
}

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    // Natively run contracts and mocked signatures cost more than the compiled ones: on testnet 20
    // cheques use about 4% of a transaction's instructions and 10 of its 16 KB of events.
    env.cost_estimate().budget().reset_unlimited();
    let admin = Address::generate(&env);
    let usdc = env.register_stellar_asset_contract_v2(admin).address();
    let cheque = env.register(Cheques, (usdc.clone(), DAY, 1u32, 180u32));
    let id = env.register(Batch, (cheque.clone(),));
    let payer = Address::generate(&env);
    StellarAssetClient::new(&env, &usdc).mint(&payer, &RICH);
    T {
        env,
        id,
        cheque,
        usdc,
        payer,
    }
}

impl T {
    fn b(&self) -> BatchClient<'_> {
        BatchClient::new(&self.env, &self.id)
    }
    fn c(&self) -> ChequesClient<'_> {
        ChequesClient::new(&self.env, &self.cheque)
    }
    fn bal(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.usdc).balance(who)
    }
    fn pay(&self, amount: i128) -> Payment {
        Payment {
            to: Address::generate(&self.env),
            amount,
            due: T0 + 30 * DAY,
            memo: String::from_str(&self.env, "December"),
        }
    }
    fn list(&self, amounts: &[i128]) -> Vec<Payment> {
        let mut v = Vec::new(&self.env);
        for a in amounts {
            v.push_back(self.pay(*a));
        }
        v
    }
    /// The call is refused with `e`, no USDC moved and no cheque exists.
    fn refused(&self, payments: &Vec<Payment>, total: i128, e: BatchError) {
        assert_eq!(
            self.b().try_write_all(&self.payer, payments, &total),
            Err(Ok(e))
        );
        assert_eq!(self.bal(&self.payer), RICH);
        assert_eq!(self.bal(&self.cheque), 0);
        assert!(self.c().try_get(&1).is_err());
    }
}

#[test]
fn everyone_gets_their_own_cheque() {
    let t = setup();
    let mut p = t.list(&[100 * USDC, 250 * USDC + 7]);
    let mut late = t.pay(3 * USDC);
    late.due = T0 + 90 * DAY;
    late.memo = String::from_str(&t.env, "Bonus");
    p.push_back(late);
    let total = 353 * USDC + 7;
    let ids = t.b().write_all(&t.payer, &p, &total);
    assert_eq!(ids, Vec::from_array(&t.env, [1u64, 2, 3]));
    for (id, want) in ids.iter().zip(p.iter()) {
        let c = t.c().get(&id);
        assert_eq!(c.payer, t.payer);
        assert_eq!(c.holder, want.to);
        assert_eq!(c.amount, want.amount);
        assert_eq!(c.due, want.due);
        assert_eq!(c.memo, want.memo);
        assert_eq!(c.status, Status::Open);
    }
    assert_eq!(t.bal(&t.payer), RICH - total);
    assert_eq!(t.bal(&t.cheque), total);
    assert_eq!(t.bal(&t.id), 0);
}

#[test]
fn the_payer_still_cannot_cancel() {
    let t = setup();
    let ids = t.b().write_all(&t.payer, &t.list(&[USDC]), &USDC);
    assert!(t.c().try_release(&ids.get(0).unwrap(), &t.payer).is_err());
    assert_eq!(t.bal(&t.cheque), USDC);
}

#[test]
fn an_empty_list_is_refused() {
    let t = setup();
    t.refused(&Vec::new(&t.env), 0, BatchError::NoPayments);
}

#[test]
fn twenty_payments_pass_and_twenty_one_are_refused() {
    let t = setup();
    t.refused(&t.list(&[USDC; 21]), 21 * USDC, BatchError::TooManyPayments);
    let ids = t
        .b()
        .write_all(&t.payer, &t.list(&[USDC; 20]), &(20 * USDC));
    assert_eq!(ids.len(), 20);
}

#[test]
fn a_payment_must_be_more_than_zero() {
    let t = setup();
    t.refused(&t.list(&[USDC, 0]), USDC, BatchError::InvalidAmount);
    // A negative amount can't be used to bring the total back under a limit.
    t.refused(&t.list(&[2 * USDC, -USDC]), USDC, BatchError::InvalidAmount);
    t.b().write_all(&t.payer, &t.list(&[1]), &1);
}

#[test]
fn a_payment_can_be_ten_thousand_and_no_more() {
    let t = setup();
    let over = 10_000 * USDC + 1;
    t.refused(&t.list(&[over]), over, BatchError::PaymentTooLarge);
    t.refused(
        &t.list(&[i128::MAX, i128::MAX]),
        0,
        BatchError::PaymentTooLarge,
    );
    let max = 10_000 * USDC;
    t.b().write_all(&t.payer, &t.list(&[max]), &max);
}

#[test]
fn a_call_can_lock_fifty_thousand_and_no_more() {
    let t = setup();
    let max = 10_000 * USDC;
    t.refused(
        &t.list(&[max, max, max, max, max, 1]),
        50_000 * USDC + 1,
        BatchError::TotalTooLarge,
    );
    t.b()
        .write_all(&t.payer, &t.list(&[max; 5]), &(50_000 * USDC));
    assert_eq!(t.bal(&t.cheque), 50_000 * USDC);
}

#[test]
fn the_total_the_payer_agreed_to_must_match() {
    let t = setup();
    let p = t.list(&[USDC, USDC]);
    t.refused(&p, 2 * USDC - 1, BatchError::TotalMismatch);
    t.refused(&p, 2 * USDC + 1, BatchError::TotalMismatch);
}

#[test]
fn a_memo_can_be_256_bytes_and_no_more() {
    let t = setup();
    let memo =
        |n: usize| String::from_str(&t.env, &StdString::from_utf8(std::vec![b'a'; n]).unwrap());
    let mut p = t.pay(USDC);
    p.memo = memo(257);
    t.refused(
        &Vec::from_array(&t.env, [p.clone()]),
        USDC,
        BatchError::MemoTooLong,
    );
    p.memo = memo(256);
    t.b()
        .write_all(&t.payer, &Vec::from_array(&t.env, [p]), &USDC);
}

#[test]
fn a_cheque_to_either_contract_is_refused() {
    let t = setup();
    for bad in [t.id.clone(), t.cheque.clone()] {
        let mut p = t.pay(USDC);
        p.to = bad;
        let list = Vec::from_array(&t.env, [t.pay(USDC), p]);
        t.refused(&list, 2 * USDC, BatchError::InvalidRecipient);
    }
}

#[test]
fn one_bad_date_undoes_the_cheques_before_it() {
    let t = setup();
    for (due, e) in [
        (T0 + DAY - 1, BatchError::DueTooSoon),
        (T0 + 180 * DAY + 1, BatchError::DueTooFar),
    ] {
        let mut p = t.pay(USDC);
        p.due = due;
        let list = Vec::from_array(&t.env, [t.pay(USDC), p]);
        t.refused(&list, 2 * USDC, e);
    }
}

#[test]
fn running_out_of_money_part_way_writes_nothing() {
    let t = setup();
    let poor = Address::generate(&t.env);
    StellarAssetClient::new(&t.env, &t.usdc).mint(&poor, &(3 * USDC));
    assert_eq!(
        t.b()
            .try_write_all(&poor, &t.list(&[2 * USDC, 2 * USDC]), &(4 * USDC)),
        Err(Ok(BatchError::WriteFailed))
    );
    assert_eq!(t.bal(&poor), 3 * USDC);
    assert!(t.c().try_get(&1).is_err());
}

/// One signature over the whole list, exactly as a wallet gives it, is enough.
#[test]
fn one_signature_covers_the_list_and_nobody_else_can_give_it() {
    let t = setup();
    let list = t.list(&[USDC, 2 * USDC]);
    let total = 3 * USDC;
    let eve = Address::generate(&t.env);
    let run = |signer: &Address| {
        let writes: std::vec::Vec<_> = list
            .iter()
            .map(|p| {
                (
                    (&t.payer, &p.to, p.amount, p.due, &p.memo).into_val(&t.env),
                    (&t.payer, &t.cheque, p.amount).into_val(&t.env),
                )
            })
            .collect::<std::vec::Vec<(Vec<soroban_sdk::Val>, Vec<soroban_sdk::Val>)>>();
        let transfers: std::vec::Vec<_> = writes
            .iter()
            .map(|(_, args)| {
                [MockAuthInvoke {
                    contract: &t.usdc,
                    fn_name: "transfer",
                    args: args.clone(),
                    sub_invokes: &[],
                }]
            })
            .collect();
        let subs: std::vec::Vec<_> = writes
            .iter()
            .zip(&transfers)
            .map(|((args, _), transfer)| MockAuthInvoke {
                contract: &t.cheque,
                fn_name: "write",
                args: args.clone(),
                sub_invokes: transfer,
            })
            .collect();
        t.env.mock_auths(&[MockAuth {
            address: signer,
            invoke: &MockAuthInvoke {
                contract: &t.id,
                fn_name: "write_all",
                args: (&t.payer, &list, total).into_val(&t.env),
                sub_invokes: &subs,
            },
        }]);
        t.b().try_write_all(&t.payer, &list, &total).is_ok()
    };
    assert!(!run(&eve));
    assert_eq!(t.bal(&t.payer), RICH);
    assert!(run(&t.payer));
    assert_eq!(t.bal(&t.payer), RICH - total);
}

#[test]
fn the_limits_are_readable_and_the_cheque_contract_is_fixed() {
    let t = setup();
    assert_eq!(
        t.b().limits(),
        Limits {
            max_payments: 20,
            max_payment: 100_000_000_000,
            max_total: 500_000_000_000,
            max_memo: 256,
        }
    );
    assert_eq!(t.b().cheque(), t.cheque);
}

#[test]
fn every_call_keeps_the_contract_alive() {
    let t = setup();
    let ttl = || {
        t.env
            .as_contract(&t.id, || t.env.storage().instance().get_ttl())
    };
    let full = ttl();
    let seq = t.env.ledger().sequence();
    t.env.ledger().set_sequence_number(seq + full - 518_400 + 1);
    assert!(ttl() < full);
    t.b().write_all(&t.payer, &t.list(&[USDC]), &USDC);
    assert_eq!(ttl(), full);
}
