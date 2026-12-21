//! The cheque contract: money is locked when written, can't be cancelled by the payer,
//! and pays exactly once, to whoever holds the cheque on the due date.

mod common;
use common::*;
use postdated_cheque::{ChequeError, Status};
use soroban_sdk::{testutils::Address as _, Address};

#[test]
fn write_locks_the_exact_amount_and_numbers_cheques_from_one() {
    let w = world();
    let before = w.bal(&w.payer);
    let a = w.write(FACE, 30);
    let b = w.write(5 * U, 10);
    assert_eq!((a, b), (1, 2));
    assert_eq!(w.bal(&w.payer), before - FACE - 5 * U);
    assert_eq!(w.bal(&w.cheque_id), FACE + 5 * U);
    let c = w.cheque().get(&a);
    assert_eq!(
        (c.payer, c.holder, c.amount, c.due, c.status),
        (
            w.payer.clone(),
            w.ada.clone(),
            FACE,
            T0 + 30 * DAY,
            Status::Open
        )
    );
}

#[test]
fn write_is_authorised_by_the_payer() {
    let w = world();
    w.write(FACE, 30);
    let auths = w.env.auths();
    assert_eq!(auths[0].0, w.payer, "the payer must sign write");
}

#[test]
fn write_refuses_bad_amounts_and_dates() {
    let w = world();
    let c = w.cheque();
    assert_err!(
        c.try_write(&w.payer, &w.ada, &0, &(T0 + 30 * DAY), &w.memo()),
        ChequeError::InvalidAmount
    );
    assert_err!(
        c.try_write(&w.payer, &w.ada, &-1, &(T0 + 30 * DAY), &w.memo()),
        ChequeError::InvalidAmount
    );
    assert_err!(
        c.try_write(&w.payer, &w.ada, &U, &(T0 + DAY - 1), &w.memo()),
        ChequeError::DueTooSoon
    );
    assert_err!(
        c.try_write(&w.payer, &w.ada, &U, &(T0 + 181 * DAY), &w.memo()),
        ChequeError::DueTooFar
    );
    assert_err!(
        c.try_write(&w.payer, &w.cheque_id, &U, &(T0 + 30 * DAY), &w.memo()),
        ChequeError::InvalidRecipient
    );
    assert_eq!(w.bal(&w.cheque_id), 0);
}

/// The try page's first refusal: the payer clicks "Cancel this cheque".
#[test]
fn payer_cannot_cancel_a_cheque() {
    let w = world();
    let id = w.write(FACE, 30);
    assert_err!(
        w.cheque().try_release(&id, &w.payer),
        ChequeError::NotHolder
    );
    assert_eq!(w.bal(&w.cheque_id), FACE);
    assert_eq!(w.cheque().get(&id).status, Status::Open);
}

#[test]
fn only_the_holder_can_transfer() {
    let w = world();
    let id = w.write(FACE, 30);
    assert_err!(
        w.cheque().try_transfer(&id, &w.stranger, &w.stranger),
        ChequeError::NotHolder
    );
    assert_err!(
        w.cheque().try_transfer(&id, &w.payer, &w.stranger),
        ChequeError::NotHolder
    );
    w.cheque().transfer(&id, &w.ada, &w.saver);
    assert_eq!(w.cheque().get(&id).holder, w.saver);
    assert_err!(
        w.cheque().try_transfer(&id, &w.ada, &w.stranger),
        ChequeError::NotHolder
    );
}

#[test]
fn settle_before_due_is_refused() {
    let w = world();
    let id = w.write(FACE, 30);
    w.at(T0 + 30 * DAY - 1);
    assert_err!(w.cheque().try_settle(&id), ChequeError::NotDue);
}

#[test]
fn settle_pays_the_current_holder_exactly_once() {
    let w = world();
    let id = w.write(FACE, 30);
    let bob = Address::generate(&w.env);
    w.cheque().transfer(&id, &w.ada, &bob);
    w.at(T0 + 30 * DAY);
    w.cheque().settle(&id);
    assert_eq!(w.bal(&bob), FACE);
    assert_eq!(w.bal(&w.ada), 0);
    assert_err!(w.cheque().try_settle(&id), ChequeError::NotOpen);
    assert_eq!(w.bal(&bob), FACE);
    assert_eq!(w.bal(&w.cheque_id), 0);
}

#[test]
fn holder_release_returns_money_to_the_payer_and_ends_the_cheque() {
    let w = world();
    let before = w.bal(&w.payer);
    let id = w.write(FACE, 30);
    w.cheque().release(&id, &w.ada);
    assert_eq!(w.bal(&w.payer), before);
    assert_eq!(w.cheque().get(&id).status, Status::Released);
    w.at(T0 + 30 * DAY);
    assert_err!(w.cheque().try_settle(&id), ChequeError::NotOpen);
}

#[test]
fn transfer_and_release_after_due_are_refused() {
    let w = world();
    let id = w.write(FACE, 30);
    w.at(T0 + 30 * DAY);
    assert_err!(
        w.cheque().try_transfer(&id, &w.ada, &w.saver),
        ChequeError::PastDue
    );
    assert_err!(w.cheque().try_release(&id, &w.ada), ChequeError::PastDue);
}

#[test]
fn unknown_cheque_is_not_found() {
    let w = world();
    assert_err!(w.cheque().try_get(&99), ChequeError::NotFound);
    assert_err!(w.cheque().try_settle(&99), ChequeError::NotFound);
}

/// Invariant: the contract always holds exactly the sum of open cheques,
/// whatever sequence of writes, transfers, releases, settles and time jumps happens.
#[test]
fn balance_equals_open_cheques_over_random_actions() {
    let w = world();
    let people = [
        w.ada.clone(),
        w.saver.clone(),
        w.late.clone(),
        w.stranger.clone(),
    ];
    let mut seed: u64 = 0x5eed;
    let mut next = || {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        seed >> 33
    };
    let mut now = T0;
    let mut written: u64 = 0;
    for _ in 0..300 {
        match next() % 5 {
            0 => {
                let amount = (next() % 500 + 1) as i128 * U;
                let days = next() % 60 + 1;
                if w.cheque()
                    .try_write(
                        &w.payer,
                        &people[(next() % 4) as usize],
                        &amount,
                        &(now + days * DAY),
                        &w.memo(),
                    )
                    .is_ok()
                {
                    written += 1;
                }
            }
            1 if written > 0 => {
                let id = next() % written + 1;
                let c = w.cheque().get(&id);
                let _ = w
                    .cheque()
                    .try_transfer(&id, &c.holder, &people[(next() % 4) as usize]);
            }
            2 if written > 0 => {
                let id = next() % written + 1;
                let c = w.cheque().get(&id);
                let _ = w.cheque().try_release(&id, &c.holder);
            }
            3 if written > 0 => {
                let _ = w.cheque().try_settle(&(next() % written + 1));
            }
            _ => {
                now += next() % (5 * DAY);
                w.at(now);
            }
        }
        let open: i128 = (1..=written)
            .map(|id| w.cheque().get(&id))
            .filter(|c| c.status == Status::Open)
            .map(|c| c.amount)
            .sum();
        assert_eq!(
            w.bal(&w.cheque_id),
            open,
            "locked balance must equal open cheques"
        );
    }
}
