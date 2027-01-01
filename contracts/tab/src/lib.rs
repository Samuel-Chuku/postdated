//! A tab for tiny payments: the payer locks USDC for one service, then signs a new running total for
//! each request, off chain and free. The service collects the last total whenever it likes, and the
//! rest goes back to the payer.
//!
//! No admin, no pause, no upgrade. Rules and errors follow the Tab section of `spec/postdated.md`.
//! One-way payment channels are a known idea; this is a small one for Postdated's allowances.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, symbol_short,
    token::TokenClient, xdr::ToXdr, Address, Bytes, BytesN, Env, String, Symbol,
};

#[cfg(test)]
mod test;

const BUMP_THRESHOLD: u32 = 30 * 17_280;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Tab {
    pub id: u64,
    /// Gets back what the service didn't earn.
    pub payer: Address,
    /// The ed25519 key that signs the running totals.
    pub key: BytesN<32>,
    /// The service. Only it is ever paid from this tab.
    pub to: Address,
    /// USDC locked when it was opened.
    pub amount: i128,
    /// What the service has collected so far.
    pub taken: i128,
    /// The payer is leaving: after this moment anyone can send the rest back. 0 if it isn't.
    pub leaves: u64,
    pub closed: bool,
    pub memo: String,
}

/// A running total and the payer's signature over it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Signed {
    pub total: i128,
    pub signature: BytesN<64>,
}

/// What the payer signs, as XDR. Good for one tab of one contract on one network.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
struct Message {
    contract: Address,
    kind: Symbol,
    network: BytesN<32>,
    tab: u64,
    total: i128,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum TabError {
    NotFound = 1,
    InvalidAmount = 2,
    InvalidRecipient = 3,
    InvalidTotal = 4,
    Closed = 5,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Opened {
    #[topic]
    pub id: u64,
    pub payer: Address,
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Collected {
    #[topic]
    pub id: u64,
    pub paid: i128,
    pub total: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Leaving {
    #[topic]
    pub id: u64,
    pub leaves: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Closed {
    #[topic]
    pub id: u64,
    pub total: i128,
    pub returned: i128,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Asset,
    Notice,
    NextId,
    Tab(u64),
}

#[contract]
pub struct Tabs;

#[contractimpl]
impl Tabs {
    /// `asset` is the token, and `notice` how many real seconds a service has to collect once the
    /// payer wants out. Both are fixed for life.
    pub fn __constructor(env: Env, asset: Address, notice: u64) {
        let s = env.storage().instance();
        s.set(&Key::Asset, &asset);
        s.set(&Key::Notice, &notice);
        s.set(&Key::NextId, &1u64);
        bump_instance(&env);
    }

    /// Locks `amount` for `to`. `key` signs the running totals. Returns the tab's id.
    pub fn open(
        env: Env,
        payer: Address,
        key: BytesN<32>,
        to: Address,
        amount: i128,
        memo: String,
    ) -> Result<u64, TabError> {
        payer.require_auth();
        bump_instance(&env);
        if amount <= 0 {
            return Err(TabError::InvalidAmount);
        }
        let me = env.current_contract_address();
        // Neither could ever use the tab.
        if to == me || to == payer {
            return Err(TabError::InvalidRecipient);
        }
        let s = env.storage().instance();
        let id: u64 = s.get(&Key::NextId).unwrap();
        s.set(&Key::NextId, &(id + 1));
        save(
            &env,
            &Tab {
                id,
                payer: payer.clone(),
                key,
                to: to.clone(),
                amount,
                taken: 0,
                leaves: 0,
                closed: false,
                memo,
            },
        );
        Opened {
            id,
            payer: payer.clone(),
            to,
            amount,
        }
        .publish(&env);
        asset(&env).transfer(&payer, &me, &amount);
        Ok(id)
    }

    /// Pays the service up to the signed total, less what it already collected. Anyone may send it,
    /// and the same one twice pays nothing. Returns what was paid.
    pub fn collect(env: Env, id: u64, last: Signed) -> Result<i128, TabError> {
        bump_instance(&env);
        let mut t = load_open(&env, id)?;
        let paid = take(&env, &mut t, &last)?;
        save(&env, &t);
        pay(&env, &t.to, paid);
        Ok(paid)
    }

    /// The service collects its last total, if it has one to collect, and the rest goes back to the
    /// payer. Once the payer's waiting period is over, anyone may do it. Returns what went back.
    pub fn close(env: Env, id: u64, last: Option<Signed>) -> Result<i128, TabError> {
        bump_instance(&env);
        let mut t = load_open(&env, id)?;
        if t.leaves == 0 || env.ledger().timestamp() < t.leaves {
            t.to.require_auth();
        }
        let paid = match last {
            Some(last) => take(&env, &mut t, &last)?,
            None => 0,
        };
        let returned = t.amount - t.taken;
        t.closed = true;
        save(&env, &t);
        Closed {
            id,
            total: t.taken,
            returned,
        }
        .publish(&env);
        pay(&env, &t.to, paid);
        pay(&env, &t.payer, returned);
        Ok(returned)
    }

    /// The payer wants the rest back. The service can still collect until the returned moment, and
    /// asking again doesn't move it.
    pub fn leave(env: Env, id: u64) -> Result<u64, TabError> {
        bump_instance(&env);
        let mut t = load_open(&env, id)?;
        t.payer.require_auth();
        if t.leaves == 0 {
            t.leaves = env.ledger().timestamp() + Self::notice(env.clone());
            save(&env, &t);
            Leaving {
                id,
                leaves: t.leaves,
            }
            .publish(&env);
        }
        Ok(t.leaves)
    }

    pub fn get(env: Env, id: u64) -> Result<Tab, TabError> {
        load(&env, id)
    }

    /// The bytes the payer's key signs for this total.
    pub fn message(env: Env, id: u64, total: i128) -> Bytes {
        Message {
            contract: env.current_contract_address(),
            kind: symbol_short!("tab_total"),
            network: env.ledger().network_id(),
            tab: id,
            total,
        }
        .to_xdr(&env)
    }

    pub fn notice(env: Env) -> u64 {
        env.storage().instance().get(&Key::Notice).unwrap()
    }

    pub fn asset(env: Env) -> Address {
        env.storage().instance().get(&Key::Asset).unwrap()
    }
}

/// Moves the tab on to a signed total. A wrong signature stops the whole call.
fn take(env: &Env, t: &mut Tab, last: &Signed) -> Result<i128, TabError> {
    if last.total < t.taken || last.total > t.amount {
        return Err(TabError::InvalidTotal);
    }
    let message = Tabs::message(env.clone(), t.id, last.total);
    env.crypto()
        .ed25519_verify(&t.key, &message, &last.signature);
    let paid = last.total - t.taken;
    t.taken = last.total;
    Collected {
        id: t.id,
        paid,
        total: t.taken,
    }
    .publish(env);
    Ok(paid)
}

/// Skips zero, so someone owed nothing can't block the other side by being unable to hold USDC.
fn pay(env: &Env, to: &Address, amount: i128) {
    if amount != 0 {
        asset(env).transfer(&env.current_contract_address(), to, &amount);
    }
}

fn asset(env: &Env) -> TokenClient<'_> {
    TokenClient::new(env, &Tabs::asset(env.clone()))
}

fn load(env: &Env, id: u64) -> Result<Tab, TabError> {
    env.storage()
        .persistent()
        .get(&Key::Tab(id))
        .ok_or(TabError::NotFound)
}

fn load_open(env: &Env, id: u64) -> Result<Tab, TabError> {
    let t = load(env, id)?;
    if t.closed {
        return Err(TabError::Closed);
    }
    Ok(t)
}

fn save(env: &Env, t: &Tab) {
    let key = Key::Tab(t.id);
    env.storage().persistent().set(&key, t);
    let max = env.storage().max_ttl();
    env.storage().persistent().extend_ttl(&key, max, max);
}

fn bump_instance(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage()
        .instance()
        .extend_ttl(BUMP_THRESHOLD.min(max), max);
}
