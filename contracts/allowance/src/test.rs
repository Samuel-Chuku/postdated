//! Allowance unit tests: what the agent's key can and can't do, each limit at its edge and one past
//! it, and the contract always holding exactly what it owes.
extern crate std;

use super::*;
use postdated_cheque::{Cheques, ChequesClient};
use soroban_sdk::{
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, Ledger as _, MockAuth, MockAuthInvoke,
    },
    token::StellarAssetClient,
};
use std::string::String as StdString;

const T0: u64 = 1_000_000;
const RICH: i128 = 1_000_000 * USDC;
const DEPOSIT: i128 = 1_000 * USDC;

struct T {
    env: Env,
    id: Address,
    cheque: Address,
    usdc: Address,
    owner: Address,
    agent: Address,
    worker: Address,
}

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    env.cost_estimate().budget().reset_unlimited();
    let admin = Address::generate(&env);
    let usdc = env.register_stellar_asset_contract_v2(admin).address();
    let cheque = env.register(Cheques, (usdc.clone(), DAY, 1u32, 180u32));
    let id = env.register(Allowances, (cheque.clone(),));
    let owner = Address::generate(&env);
    StellarAssetClient::new(&env, &usdc).mint(&owner, &RICH);
    T {
        id,
        cheque,
        usdc,
        owner,
        agent: Address::generate(&env),
        worker: Address::generate(&env),
        env,
    }
}

impl T {
    fn a(&self) -> AllowancesClient<'_> {
        AllowancesClient::new(&self.env, &self.id)
    }
    fn c(&self) -> ChequesClient<'_> {
        ChequesClient::new(&self.env, &self.cheque)
    }
    fn bal(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.usdc).balance(who)
    }
    fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }
    fn at(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }
    fn memo(&self, n: usize) -> String {
        String::from_str(
            &self.env,
            &StdString::from_utf8(std::vec![b'a'; n]).unwrap(),
        )
    }
    /// 100 a cheque, 250 a day, 7 days, 1,000 in it.
    fn opened(&self) -> u64 {
        self.open(100 * USDC, 250 * USDC, DEPOSIT)
    }
    fn open(&self, per_cheque: i128, per_day: i128, amount: i128) -> u64 {
        let until = self.now() + 7 * DAY;
        self.a().open(
            &self.owner,
            &self.agent,
            &per_cheque,
            &per_day,
            &until,
            &amount,
        )
    }
    fn write(&self, id: u64, amount: i128) -> Result<u64, AllowanceError> {
        self.write_to(id, &self.worker, amount, self.now() + 30 * DAY, 8)
    }
    fn write_to(
        &self,
        id: u64,
        to: &Address,
        amount: i128,
        due: u64,
        memo: usize,
    ) -> Result<u64, AllowanceError> {
        match self.a().try_write(&id, to, &amount, &due, &self.memo(memo)) {
            Ok(r) => Ok(r.unwrap()),
            Err(e) => Err(e.unwrap()),
        }
    }
    /// The write is refused with `e` and the money and the record are untouched.
    fn refused(&self, id: u64, amount: i128, e: AllowanceError) {
        let (before, held) = (self.a().get(&id), self.bal(&self.id));
        assert_eq!(self.write(id, amount), Err(e));
        assert_eq!(self.a().get(&id), before);
        assert_eq!(self.bal(&self.id), held);
    }
}

#[test]
fn the_agent_writes_a_cheque_with_the_owners_money() {
    let t = setup();
    let id = t.opened();
    assert_eq!(id, 1);
    assert_eq!(t.bal(&t.owner), RICH - DEPOSIT);
    assert_eq!(t.bal(&t.id), DEPOSIT);
    let n = t.write(id, 40 * USDC).unwrap();
    let c = t.c().get(&n);
    assert_eq!(c.payer, t.id);
    assert_eq!(c.holder, t.worker);
    assert_eq!(c.amount, 40 * USDC);
    assert_eq!(c.due, T0 + 30 * DAY);
    assert_eq!(t.bal(&t.cheque), 40 * USDC);
    assert_eq!(t.bal(&t.id), DEPOSIT - 40 * USDC);
    let a = t.a().get(&id);
    assert_eq!(a.balance, DEPOSIT - 40 * USDC);
    assert_eq!(a.agent, t.agent);
    assert_eq!(a.recent.len(), 1);
    // The agent itself never holds any.
    assert_eq!(t.bal(&t.agent), 0);
    assert_eq!(t.open(USDC, USDC, USDC), 2);
}

#[test]
fn each_action_needs_the_right_key() {
    let t = setup();
    let id = t.opened();
    let due = T0 + 30 * DAY;
    let memo = t.memo(3);
    let signed = |who: &Address, fn_name: &str, args: Vec<soroban_sdk::Val>, pays: Option<i128>| {
        let pay: std::vec::Vec<_> = pays
            .iter()
            .map(|n| MockAuthInvoke {
                contract: &t.usdc,
                fn_name: "transfer",
                args: (&t.owner, &t.id, *n).into_val(&t.env),
                sub_invokes: &[],
            })
            .collect();
        t.env.mock_auths(&[MockAuth {
            address: who,
            invoke: &MockAuthInvoke {
                contract: &t.id,
                fn_name,
                args,
                sub_invokes: &pay,
            },
        }]);
    };
    let eve = Address::generate(&t.env);

    // Only the agent writes, not even the owner.
    for who in [&t.owner, &eve, &t.agent] {
        signed(
            who,
            "write",
            (id, &t.worker, USDC, due, &memo).into_val(&t.env),
            None,
        );
        let ok = t.a().try_write(&id, &t.worker, &USDC, &due, &memo).is_ok();
        assert_eq!(ok, *who == t.agent);
    }
    // Only the owner tops up, opens in their own name, or closes.
    for who in [&t.agent, &eve, &t.owner] {
        signed(who, "top_up", (id, USDC).into_val(&t.env), Some(USDC));
        assert_eq!(t.a().try_top_up(&id, &USDC).is_ok(), *who == t.owner);
    }
    for who in [&t.agent, &eve, &t.owner] {
        let until = T0 + DAY;
        signed(
            who,
            "open",
            (&t.owner, &t.agent, USDC, USDC, until, USDC).into_val(&t.env),
            Some(USDC),
        );
        let r = t
            .a()
            .try_open(&t.owner, &t.agent, &USDC, &USDC, &until, &USDC);
        assert_eq!(r.is_ok(), *who == t.owner);
    }
    for who in [&t.agent, &eve, &t.owner] {
        signed(who, "close", (id,).into_val(&t.env), None);
        assert_eq!(t.a().try_close(&id).is_ok(), *who == t.owner);
    }
}

#[test]
fn one_cheque_can_reach_its_limit_and_no_more() {
    let t = setup();
    let id = t.opened();
    t.refused(id, 100 * USDC + 1, AllowanceError::OverChequeLimit);
    t.refused(id, 0, AllowanceError::InvalidAmount);
    t.refused(id, -USDC, AllowanceError::InvalidAmount);
    t.refused(id, i128::MAX, AllowanceError::OverChequeLimit);
    t.write(id, 100 * USDC).unwrap();
}

#[test]
fn the_day_limit_slides_with_the_clock() {
    let t = setup();
    let id = t.opened();
    t.write(id, 100 * USDC).unwrap();
    t.at(T0 + DAY / 2);
    t.write(id, 100 * USDC).unwrap();
    t.refused(id, 50 * USDC + 1, AllowanceError::OverDayLimit);
    t.write(id, 50 * USDC).unwrap();
    t.refused(id, 1, AllowanceError::OverDayLimit);
    // One second before the first cheque is a day old, nothing is freed.
    t.at(T0 + DAY - 1);
    t.refused(id, 1, AllowanceError::OverDayLimit);
    assert_eq!(t.a().available(&id), 0);
    // Then only the first one's 100 is, not the whole limit.
    t.at(T0 + DAY);
    assert_eq!(t.a().available(&id), 100 * USDC);
    t.write(id, 100 * USDC).unwrap();
    t.refused(id, 1, AllowanceError::OverDayLimit);
    assert_eq!(t.a().get(&id).recent.len(), 3);
}

#[test]
fn twenty_cheques_a_day_and_no_more() {
    let t = setup();
    let id = t.opened();
    for _ in 0..20 {
        t.write(id, USDC).unwrap();
    }
    t.refused(id, USDC, AllowanceError::TooManyCheques);
    assert_eq!(t.a().available(&id), 0);
    t.at(T0 + DAY);
    t.write(id, USDC).unwrap();
}

#[test]
fn an_allowance_cannot_spend_another_ones_money() {
    let t = setup();
    let small = t.open(100 * USDC, 250 * USDC, 30 * USDC);
    let big = t.opened();
    t.refused(small, 30 * USDC + 1, AllowanceError::NotEnoughLeft);
    t.write(small, 30 * USDC).unwrap();
    t.refused(small, 1, AllowanceError::NotEnoughLeft);
    assert_eq!(t.a().get(&big).balance, DEPOSIT);
    assert_eq!(t.bal(&t.id), DEPOSIT);
}

#[test]
fn nothing_after_the_end_date() {
    let t = setup();
    let id = t.opened();
    t.at(T0 + 7 * DAY - 1);
    assert_eq!(t.a().available(&id), 100 * USDC);
    t.write(id, USDC).unwrap();
    t.at(T0 + 7 * DAY);
    t.refused(id, USDC, AllowanceError::Expired);
    assert_eq!(t.a().available(&id), 0);
    assert_eq!(
        t.a().try_top_up(&id, &USDC),
        Err(Ok(AllowanceError::Expired))
    );
    // The owner's money isn't stuck.
    assert_eq!(t.a().close(&id), DEPOSIT - USDC);
    assert_eq!(t.bal(&t.owner), RICH - USDC);
}

#[test]
fn closing_stops_the_agent_and_returns_the_rest_once() {
    let t = setup();
    let id = t.opened();
    let other = t.opened();
    let n = t.write(id, 60 * USDC).unwrap();
    assert_eq!(t.a().close(&id), DEPOSIT - 60 * USDC);
    assert_eq!(t.bal(&t.owner), RICH - DEPOSIT - 60 * USDC);
    t.refused(id, USDC, AllowanceError::Closed);
    assert_eq!(t.a().available(&id), 0);
    assert_eq!(t.a().try_close(&id), Err(Ok(AllowanceError::Closed)));
    assert_eq!(
        t.a().try_top_up(&id, &USDC),
        Err(Ok(AllowanceError::Closed))
    );
    assert_eq!(t.a().get(&other).balance, DEPOSIT);
    // A cheque already written still pays.
    t.at(T0 + 30 * DAY);
    t.c().settle(&n);
    assert_eq!(t.bal(&t.worker), 60 * USDC);
}

#[test]
fn an_empty_allowance_can_be_closed() {
    let t = setup();
    let id = t.open(USDC, USDC, USDC);
    t.write(id, USDC).unwrap();
    assert_eq!(t.a().available(&id), 0);
    assert_eq!(t.a().close(&id), 0);
}

#[test]
fn a_returned_cheque_goes_to_the_owner_once() {
    let t = setup();
    let id = t.opened();
    let n = t.write(id, 60 * USDC).unwrap();
    let kept = t.write(id, 10 * USDC).unwrap();
    assert_eq!(t.a().try_reclaim(&n), Err(Ok(AllowanceError::NotReturned)));
    // Neither the agent nor the owner can take it back; only the holder can return it.
    assert!(t.c().try_release(&n, &t.agent).is_err());
    assert!(t.c().try_release(&n, &t.owner).is_err());
    t.c().release(&n, &t.worker);
    let before = t.bal(&t.owner);
    assert_eq!(t.a().reclaim(&n), 60 * USDC);
    assert_eq!(t.bal(&t.owner), before + 60 * USDC);
    assert_eq!(t.a().try_reclaim(&n), Err(Ok(AllowanceError::NotFound)));
    // It frees nothing for the agent.
    let a = t.a().get(&id);
    assert_eq!(a.balance, DEPOSIT - 70 * USDC);
    assert_eq!(t.bal(&t.id), a.balance);
    t.at(T0 + 30 * DAY);
    t.c().settle(&kept);
    assert_eq!(
        t.a().try_reclaim(&kept),
        Err(Ok(AllowanceError::NotReturned))
    );
}

#[test]
fn someone_elses_cheque_cannot_be_reclaimed() {
    let t = setup();
    t.opened();
    let n = t
        .c()
        .write(&t.owner, &t.worker, &USDC, &(T0 + 30 * DAY), &t.memo(1));
    t.c().release(&n, &t.worker);
    assert_eq!(t.a().try_reclaim(&n), Err(Ok(AllowanceError::NotFound)));
    assert_eq!(t.bal(&t.id), DEPOSIT);
}

#[test]
fn the_owners_limits_stay_inside_the_contracts() {
    let t = setup();
    let open = |per_cheque: i128, per_day: i128| {
        t.a()
            .try_open(
                &t.owner,
                &t.agent,
                &per_cheque,
                &per_day,
                &(T0 + DAY),
                &USDC,
            )
            .map(|r| r.unwrap())
    };
    let bad = Err(Ok(AllowanceError::InvalidLimit));
    assert_eq!(open(0, USDC), bad);
    assert_eq!(open(-1, USDC), bad);
    assert_eq!(open(10_000 * USDC + 1, 50_000 * USDC), bad);
    assert_eq!(open(10_000 * USDC, 50_000 * USDC + 1), bad);
    assert_eq!(open(USDC, USDC - 1), bad);
    assert_eq!(t.bal(&t.id), 0);
    assert_eq!(open(10_000 * USDC, 50_000 * USDC), Ok(1));
    assert_eq!(open(1, 1), Ok(2));
}

#[test]
fn the_end_date_is_at_most_ninety_days_away() {
    let t = setup();
    let open = |until: u64| {
        t.a()
            .try_open(&t.owner, &t.agent, &USDC, &USDC, &until, &USDC)
            .map(|r| r.unwrap())
    };
    let bad = Err(Ok(AllowanceError::InvalidExpiry));
    assert_eq!(open(T0), bad);
    assert_eq!(open(T0 + 90 * DAY + 1), bad);
    assert_eq!(open(u64::MAX), bad);
    assert_eq!(open(T0 + 1), Ok(1));
    assert_eq!(open(T0 + 90 * DAY), Ok(2));
}

#[test]
fn an_allowance_holds_fifty_thousand_and_no_more() {
    let t = setup();
    let max = 50_000 * USDC;
    let until = T0 + DAY;
    let open = |n: i128| {
        t.a()
            .try_open(&t.owner, &t.agent, &USDC, &USDC, &until, &n)
            .map(|r| r.unwrap())
    };
    assert_eq!(open(0), Err(Ok(AllowanceError::InvalidAmount)));
    assert_eq!(open(-1), Err(Ok(AllowanceError::InvalidAmount)));
    assert_eq!(open(max + 1), Err(Ok(AllowanceError::BalanceTooLarge)));
    assert_eq!(open(max - 5), Ok(1));
    let top = |n: i128| t.a().try_top_up(&1, &n).map(|r| r.unwrap());
    assert_eq!(top(0), Err(Ok(AllowanceError::InvalidAmount)));
    assert_eq!(top(6), Err(Ok(AllowanceError::BalanceTooLarge)));
    assert_eq!(top(i128::MAX), Err(Ok(AllowanceError::BalanceTooLarge)));
    assert_eq!(top(5), Ok(()));
    assert_eq!(t.a().get(&1).balance, max);
    assert_eq!(t.bal(&t.id), max);
}

#[test]
fn the_agent_needs_its_own_key() {
    let t = setup();
    for bad in [&t.owner, &t.id] {
        assert_eq!(
            t.a()
                .try_open(&t.owner, bad, &USDC, &USDC, &(T0 + DAY), &USDC),
            Err(Ok(AllowanceError::InvalidAgent))
        );
    }
}

#[test]
fn a_bad_cheque_is_refused_and_costs_nothing() {
    let t = setup();
    let id = t.opened();
    let due = T0 + 30 * DAY;
    for (to, due, memo, e) in [
        (&t.id, due, 8, AllowanceError::InvalidRecipient),
        (&t.cheque, due, 8, AllowanceError::InvalidRecipient),
        (&t.worker, due, 257, AllowanceError::MemoTooLong),
        (&t.worker, T0 + DAY - 1, 8, AllowanceError::DueTooSoon),
        (&t.worker, T0 + 180 * DAY + 1, 8, AllowanceError::DueTooFar),
    ] {
        assert_eq!(t.write_to(id, to, USDC, due, memo), Err(e));
    }
    let a = t.a().get(&id);
    assert_eq!(a.balance, DEPOSIT);
    assert_eq!(a.recent.len(), 0);
    assert_eq!(t.bal(&t.id), DEPOSIT);
    t.write_to(id, &t.worker, USDC, due, 256).unwrap();
}

#[test]
fn unknown_ids_are_refused() {
    let t = setup();
    assert_eq!(t.write(9, USDC), Err(AllowanceError::NotFound));
    assert_eq!(t.a().try_get(&9), Err(Ok(AllowanceError::NotFound)));
    assert_eq!(t.a().try_available(&9), Err(Ok(AllowanceError::NotFound)));
    assert_eq!(t.a().try_close(&9), Err(Ok(AllowanceError::NotFound)));
    assert_eq!(
        t.a().try_top_up(&9, &USDC),
        Err(Ok(AllowanceError::NotFound))
    );
}

/// 300 pseudo-random actions on three allowances: the contract always holds the sum of their
/// balances plus returned cheques nobody has collected yet, and no 24 hours go over a limit.
#[test]
fn it_always_holds_exactly_what_it_owes() {
    let t = setup();
    let ids = [t.opened(), t.opened(), t.opened()];
    let mut x: u64 = 7;
    let mut next = |n: u64| {
        x = x
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (x >> 33) % n
    };
    let mut open: std::vec::Vec<(u64, i128)> = std::vec![];
    let mut returned: std::vec::Vec<(u64, i128)> = std::vec![];
    let mut log: std::vec::Vec<(u64, u64, i128)> = std::vec![];
    let mut wrote = 0;
    for _ in 0..300 {
        let id = ids[next(3) as usize];
        match next(10) {
            0..=4 => {
                let amount = (1 + next(120)) as i128 * USDC;
                let room = t.a().available(&id);
                let r = t.write(id, amount);
                assert_eq!(r.is_ok(), amount <= room);
                if let Ok(n) = r {
                    open.push((n, amount));
                    log.push((id, t.now(), amount));
                    wrote += 1;
                }
            }
            5 => {
                let _ = t.a().try_top_up(&id, &(next(200) as i128 * USDC));
            }
            6 if !open.is_empty() => {
                let c = open.remove(next(open.len() as u64) as usize);
                if t.c().try_release(&c.0, &t.worker).is_ok() {
                    returned.push(c);
                }
            }
            7 if !returned.is_empty() => {
                let c = returned.remove(next(returned.len() as u64) as usize);
                assert_eq!(t.a().reclaim(&c.0), c.1);
            }
            _ => t.at(t.now() + next(DAY / 8)),
        }
        let owed: i128 = ids.iter().map(|i| t.a().get(i).balance).sum::<i128>()
            + returned.iter().map(|c| c.1).sum::<i128>();
        assert_eq!(t.bal(&t.id), owed);
        for i in ids {
            let day: i128 = log
                .iter()
                .filter(|(a, at, _)| *a == i && at + DAY > t.now())
                .map(|l| l.2)
                .sum();
            assert!(day <= 250 * USDC);
        }
    }
    assert!(wrote > 20);
}

#[test]
fn the_limits_are_readable_and_the_cheque_contract_is_fixed() {
    let t = setup();
    assert_eq!(
        t.a().limits(),
        Limits {
            max_per_cheque: 100_000_000_000,
            max_per_day: 500_000_000_000,
            max_balance: 500_000_000_000,
            max_cheques_a_day: 20,
            max_days: 90,
            max_memo: 256,
        }
    );
    assert_eq!(t.a().cheque(), t.cheque);
}

#[test]
fn every_write_keeps_the_records_alive() {
    let t = setup();
    let id = t.opened();
    let ttl = |key: Option<Key>| {
        t.env.as_contract(&t.id, || match &key {
            Some(k) => t.env.storage().persistent().get_ttl(k),
            None => t.env.storage().instance().get_ttl(),
        })
    };
    let full = ttl(None);
    assert_eq!(ttl(Some(Key::Allowance(id))), full);
    let seq = t.env.ledger().sequence();
    t.env.ledger().set_sequence_number(seq + full - 518_400 + 1);
    assert!(ttl(None) < full);
    let n = t.write(id, USDC).unwrap();
    assert_eq!(ttl(None), full);
    assert_eq!(ttl(Some(Key::Allowance(id))), full);
    assert_eq!(ttl(Some(Key::OwnerOf(n))), full);
}
