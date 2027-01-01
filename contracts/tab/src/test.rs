//! Tab unit tests: what a signature is good for, who can end a tab and when, and the contract always
//! holding exactly what it owes.
extern crate std;

use super::*;
use ed25519_dalek::{Signer as _, SigningKey};
use soroban_sdk::{
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, Ledger as _, MockAuth, MockAuthInvoke,
    },
    token::StellarAssetClient,
    IntoVal,
};

const T0: u64 = 1_000_000;
const NOTICE: u64 = 120;
const USDC: i128 = 10_000_000;
const RICH: i128 = 1_000 * USDC;

struct T {
    env: Env,
    id: Address,
    usdc: Address,
    payer: Address,
    to: Address,
    key: SigningKey,
}

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(T0);
    let admin = Address::generate(&env);
    let usdc = env.register_stellar_asset_contract_v2(admin).address();
    let payer = Address::generate(&env);
    StellarAssetClient::new(&env, &usdc).mint(&payer, &RICH);
    T {
        id: env.register(Tabs, (usdc.clone(), NOTICE)),
        usdc,
        payer,
        to: Address::generate(&env),
        key: SigningKey::from_bytes(&[7; 32]),
        env,
    }
}

impl T {
    fn c(&self) -> TabsClient<'_> {
        TabsClient::new(&self.env, &self.id)
    }
    fn bal(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.usdc).balance(who)
    }
    fn at(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }
    fn public(&self) -> BytesN<32> {
        BytesN::from_array(&self.env, &self.key.verifying_key().to_bytes())
    }
    fn open(&self, amount: i128) -> u64 {
        self.try_open(&self.to, amount).unwrap()
    }
    fn try_open(&self, to: &Address, amount: i128) -> Result<u64, TabError> {
        let memo = String::from_str(&self.env, "Answers");
        match self
            .c()
            .try_open(&self.payer, &self.public(), to, &amount, &memo)
        {
            Ok(r) => Ok(r.unwrap()),
            Err(e) => Err(e.unwrap()),
        }
    }
    fn sign(&self, tab: u64, total: i128) -> Signed {
        self.sign_with(&self.key, &self.c(), tab, total)
    }
    fn sign_with(&self, key: &SigningKey, c: &TabsClient, tab: u64, total: i128) -> Signed {
        let m: std::vec::Vec<u8> = c.message(&tab, &total).iter().collect();
        Signed {
            total,
            signature: BytesN::from_array(&self.env, &key.sign(&m).to_bytes()),
        }
    }
}

#[test]
fn a_service_is_paid_bit_by_bit_and_the_rest_goes_back() {
    let t = setup();
    let id = t.open(5 * USDC);
    assert_eq!(id, 1);
    assert_eq!((t.bal(&t.payer), t.bal(&t.id)), (RICH - 5 * USDC, 5 * USDC));
    let tab = t.c().get(&id);
    assert_eq!((tab.amount, tab.taken, tab.leaves), (5 * USDC, 0, 0));
    assert_eq!((&tab.payer, &tab.to), (&t.payer, &t.to));
    assert!(!tab.closed);
    // Only the last total matters: the ones before it are never sent.
    assert_eq!(t.c().collect(&id, &t.sign(id, 3 * USDC)), 3 * USDC);
    assert_eq!(t.bal(&t.to), 3 * USDC);
    assert_eq!(t.c().close(&id, &Some(t.sign(id, 4 * USDC))), USDC);
    assert_eq!((t.bal(&t.to), t.bal(&t.id)), (4 * USDC, 0));
    assert_eq!(t.bal(&t.payer), RICH - 4 * USDC);
    let tab = t.c().get(&id);
    assert!(tab.closed);
    assert_eq!(tab.taken, 4 * USDC);
    assert_eq!(t.open(USDC), 2);
}

#[test]
fn the_same_total_pays_once_and_never_goes_down() {
    let t = setup();
    let id = t.open(5 * USDC);
    let (two, three) = (t.sign(id, 2 * USDC), t.sign(id, 3 * USDC));
    assert_eq!(t.c().collect(&id, &three), 3 * USDC);
    assert_eq!(t.c().collect(&id, &three), 0);
    let bad = Err(Ok(TabError::InvalidTotal));
    assert_eq!(t.c().try_collect(&id, &two), bad);
    assert_eq!(t.c().try_close(&id, &Some(two)), bad);
    assert_eq!(t.bal(&t.to), 3 * USDC);
    // Closing with a total already collected is fine.
    assert_eq!(t.c().close(&id, &Some(three)), 2 * USDC);
}

#[test]
fn a_tab_never_pays_more_than_it_holds() {
    let t = setup();
    let id = t.open(5 * USDC);
    t.open(5 * USDC);
    let bad = Err(Ok(TabError::InvalidTotal));
    for n in [5 * USDC + 1, i128::MAX, -1] {
        assert_eq!(t.c().try_collect(&id, &t.sign(id, n)), bad);
    }
    assert_eq!(t.c().collect(&id, &t.sign(id, 5 * USDC)), 5 * USDC);
    assert_eq!(t.bal(&t.id), 5 * USDC);
    assert_eq!(t.c().close(&id, &None), 0);
}

#[test]
fn a_signature_is_good_for_one_total_tab_contract_and_network() {
    let t = setup();
    let (id, other) = (t.open(5 * USDC), t.open(5 * USDC));
    let twin = TabsClient::new(&t.env, &t.env.register(Tabs, (t.usdc.clone(), NOTICE)));
    let thief = SigningKey::from_bytes(&[8; 32]);
    let mut changed = t.sign(id, USDC);
    changed.total = 2 * USDC;
    for wrong in [
        changed,
        t.sign(other, USDC),
        t.sign_with(&t.key, &twin, id, USDC),
        t.sign_with(&thief, &t.c(), id, USDC),
    ] {
        assert!(t.c().try_collect(&id, &wrong).is_err());
        assert!(t.c().try_close(&id, &Some(wrong)).is_err());
    }
    let here = t.sign(id, USDC);
    let net = t.env.ledger().network_id();
    t.env.ledger().set_network_id([9; 32]);
    assert!(t.c().try_collect(&id, &here).is_err());
    t.env.ledger().set_network_id(net.to_array());
    assert_eq!(t.bal(&t.to), 0);
    assert_eq!(t.c().collect(&id, &here), USDC);
    // Longer than a transaction hash, which is what the same key signs elsewhere.
    assert!(t.c().message(&id, &USDC).len() > 32);
}

#[test]
fn leaving_gives_the_service_time_to_collect() {
    let t = setup();
    let id = t.open(5 * USDC);
    t.at(T0 + 50);
    assert_eq!(t.c().leave(&id), T0 + 50 + NOTICE);
    // Asking again doesn't start it over, or cut it short.
    t.at(T0 + 60);
    assert_eq!(t.c().leave(&id), T0 + 50 + NOTICE);
    assert_eq!(t.c().collect(&id, &t.sign(id, USDC)), USDC);
    assert_eq!(t.c().get(&id).leaves, T0 + 50 + NOTICE);
    // Before the time is up, closing takes the service's signature.
    t.env.mock_auths(&[]);
    t.at(T0 + 50 + NOTICE - 1);
    assert!(t.c().try_close(&id, &None).is_err());
    // After it, nobody's. Late is still in time until someone closes it.
    t.at(T0 + 50 + NOTICE);
    assert_eq!(t.c().collect(&id, &t.sign(id, 2 * USDC)), USDC);
    assert_eq!(t.c().close(&id, &None), 3 * USDC);
    assert_eq!(t.bal(&t.payer), RICH - 2 * USDC);
}

#[test]
fn each_action_needs_the_right_signature() {
    let t = setup();
    let id = t.open(5 * USDC);
    let signed = |who: &Address, fn_name: &str, args: soroban_sdk::Vec<soroban_sdk::Val>| {
        t.env.mock_auths(&[MockAuth {
            address: who,
            invoke: &MockAuthInvoke {
                contract: &t.id,
                fn_name,
                args,
                sub_invokes: &[],
            },
        }]);
    };
    // Anyone can send a signed total, as it only ever pays the service.
    t.env.mock_auths(&[]);
    assert_eq!(t.c().collect(&id, &t.sign(id, USDC)), USDC);
    assert_eq!(t.bal(&t.to), USDC);
    let eve = Address::generate(&t.env);
    let memo = String::from_str(&t.env, "");
    signed(
        &eve,
        "open",
        (&t.payer, t.public(), &t.to, USDC, &memo).into_val(&t.env),
    );
    assert!(t
        .c()
        .try_open(&t.payer, &t.public(), &t.to, &USDC, &memo)
        .is_err());
    for who in [&eve, &t.to, &t.payer] {
        signed(who, "leave", (id,).into_val(&t.env));
        assert_eq!(t.c().try_leave(&id).is_ok(), *who == t.payer);
    }
    let none: Option<Signed> = None;
    for who in [&eve, &t.payer, &t.to] {
        signed(who, "close", (id, &none).into_val(&t.env));
        assert_eq!(t.c().try_close(&id, &none).is_ok(), *who == t.to);
    }
}

#[test]
fn nothing_happens_to_a_closed_tab() {
    let t = setup();
    let id = t.open(5 * USDC);
    t.open(5 * USDC);
    t.c().close(&id, &None);
    assert_eq!(t.bal(&t.payer), RICH - 5 * USDC);
    let over = TabError::Closed;
    assert_eq!(t.c().try_collect(&id, &t.sign(id, 1)), Err(Ok(over)));
    assert_eq!(t.c().try_close(&id, &None), Err(Ok(over)));
    assert_eq!(t.c().try_leave(&id), Err(Ok(over)));
    assert_eq!(t.bal(&t.id), 5 * USDC);
}

#[test]
fn bad_tabs_are_refused() {
    let t = setup();
    for n in [0, -1] {
        assert_eq!(t.try_open(&t.to, n), Err(TabError::InvalidAmount));
    }
    for to in [&t.id, &t.payer] {
        assert_eq!(t.try_open(to, USDC), Err(TabError::InvalidRecipient));
    }
    assert_eq!(t.bal(&t.payer), RICH);
    assert_eq!(t.open(1), 1);
    assert!(matches!(t.c().try_get(&9), Err(Ok(TabError::NotFound))));
    assert_eq!(t.c().try_leave(&9), Err(Ok(TabError::NotFound)));
    assert_eq!(t.c().try_close(&9, &None), Err(Ok(TabError::NotFound)));
}

#[test]
fn the_asset_and_the_waiting_period_are_fixed() {
    let t = setup();
    assert_eq!(t.c().asset(), t.usdc);
    assert_eq!(t.c().notice(), NOTICE);
}

#[test]
fn every_write_keeps_the_records_alive() {
    let t = setup();
    let id = t.open(5 * USDC);
    let ttl = |tab: bool| {
        t.env.as_contract(&t.id, || match tab {
            true => t.env.storage().persistent().get_ttl(&Key::Tab(id)),
            false => t.env.storage().instance().get_ttl(),
        })
    };
    let full = ttl(false);
    assert_eq!(ttl(true), full);
    let seq = t.env.ledger().sequence();
    t.env.ledger().set_sequence_number(seq + full - 518_400 + 1);
    assert!(ttl(false) < full);
    t.c().collect(&id, &t.sign(id, 1));
    assert_eq!((ttl(false), ttl(true)), (full, full));
}

/// 300 pseudo-random actions on many tabs: the contract always holds what the open ones have left.
#[test]
fn it_always_holds_exactly_what_it_owes() {
    let t = setup();
    t.env.cost_estimate().budget().reset_unlimited();
    let mut x: u64 = 7;
    let mut next = |n: u64| {
        x = x
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (x >> 33) % n
    };
    let mut count = 0;
    let mut closed = 0;
    for _ in 0..300 {
        let id = 1 + next(count.max(1));
        let total = next(6 * USDC as u64) as i128;
        match next(6) {
            0 => count = t.open(1 + next(5 * USDC as u64) as i128),
            1 | 2 => {
                let _ = t.c().try_collect(&id, &t.sign(id, total));
            }
            3 => {
                let last = (next(2) == 0).then(|| t.sign(id, total));
                closed += matches!(t.c().try_close(&id, &last), Ok(Ok(_))) as u32;
            }
            4 => {
                let _ = t.c().try_leave(&id);
            }
            _ => t.at(t.env.ledger().timestamp() + next(NOTICE)),
        }
        let all = (1..=count).map(|i| t.c().get(&i));
        let owed: i128 = all
            .clone()
            .filter(|t| !t.closed)
            .map(|t| t.amount - t.taken)
            .sum();
        let earned: i128 = all.map(|t| t.taken).sum();
        assert_eq!((t.bal(&t.id), t.bal(&t.to)), (owed, earned));
    }
    assert!(closed > 10);
}
