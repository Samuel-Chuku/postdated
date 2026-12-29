//! Pay a team: one signature writes up to 20 cheques, all of them or none.
//!
//! It never holds money: each cheque's USDC goes straight from the payer to the cheque contract.
//! No admin, no pause, no upgrade, so nobody can raise the limits below. Rules and errors follow
//! the Batch section of `spec/postdated.md`.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, Address, Env, String, Vec,
};

#[cfg(test)]
mod test;

const USDC: i128 = 10_000_000;
/// The most cheques in one call.
pub const MAX_PAYMENTS: u32 = 20;
/// The most one cheque can be for: the largest the Cash now pool buys.
pub const MAX_PAYMENT: i128 = 10_000 * USDC;
/// The most one call can lock.
pub const MAX_TOTAL: i128 = 50_000 * USDC;
/// In bytes: 64 characters of up to 4 bytes each.
pub const MAX_MEMO: u32 = 256;

const INSTANCE_BUMP_THRESHOLD: u32 = 30 * 17_280;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payment {
    pub to: Address,
    pub amount: i128,
    pub due: u64,
    pub memo: String,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Limits {
    pub max_payments: u32,
    pub max_payment: i128,
    pub max_total: i128,
    pub max_memo: u32,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum BatchError {
    NoPayments = 1,
    TooManyPayments = 2,
    InvalidAmount = 3,
    PaymentTooLarge = 4,
    TotalTooLarge = 5,
    TotalMismatch = 6,
    MemoTooLong = 7,
    InvalidRecipient = 8,
    DueTooSoon = 9,
    DueTooFar = 10,
    WriteFailed = 11,
}

/// The cheque contract's own errors that a payment can cause.
#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
enum Refusal {
    InvalidAmount = 1,
    DueTooSoon = 2,
    DueTooFar = 3,
    InvalidRecipient = 9,
}

#[allow(dead_code)]
#[contractclient(name = "ChequeClient")]
trait ChequeApi {
    fn write(
        env: Env,
        payer: Address,
        to: Address,
        amount: i128,
        due: u64,
        memo: String,
    ) -> Result<u64, Refusal>;
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Cheque,
}

#[contract]
pub struct Batch;

#[contractimpl]
impl Batch {
    /// `cheque` is fixed for life.
    pub fn __constructor(env: Env, cheque: Address) {
        env.storage().instance().set(&Key::Cheque, &cheque);
        bump_instance(&env);
    }

    /// Writes one cheque per payment and returns their ids in the same order. `total` is the sum the
    /// payer agrees to lock. Every limit is checked before the first cheque; any refusal undoes them all.
    pub fn write_all(
        env: Env,
        payer: Address,
        payments: Vec<Payment>,
        total: i128,
    ) -> Result<Vec<u64>, BatchError> {
        payer.require_auth();
        bump_instance(&env);
        check(&env, &payments, total)?;

        let cheque = ChequeClient::new(&env, &Self::cheque(env.clone()));
        let mut ids = Vec::new(&env);
        for p in payments.iter() {
            match cheque.try_write(&payer, &p.to, &p.amount, &p.due, &p.memo) {
                Ok(Ok(id)) => ids.push_back(id),
                Err(Ok(e)) => return Err(e.into()),
                _ => return Err(BatchError::WriteFailed),
            }
        }
        Ok(ids)
    }

    pub fn limits(_env: Env) -> Limits {
        Limits {
            max_payments: MAX_PAYMENTS,
            max_payment: MAX_PAYMENT,
            max_total: MAX_TOTAL,
            max_memo: MAX_MEMO,
        }
    }

    pub fn cheque(env: Env) -> Address {
        env.storage().instance().get(&Key::Cheque).unwrap()
    }
}

fn check(env: &Env, payments: &Vec<Payment>, total: i128) -> Result<(), BatchError> {
    if payments.is_empty() {
        return Err(BatchError::NoPayments);
    }
    if payments.len() > MAX_PAYMENTS {
        return Err(BatchError::TooManyPayments);
    }
    // At most 20 amounts of at most MAX_PAYMENT each, so the sum can't overflow.
    let mut sum: i128 = 0;
    for p in payments.iter() {
        if p.amount <= 0 {
            return Err(BatchError::InvalidAmount);
        }
        if p.amount > MAX_PAYMENT {
            return Err(BatchError::PaymentTooLarge);
        }
        if p.memo.len() > MAX_MEMO {
            return Err(BatchError::MemoTooLong);
        }
        // This contract can't cash or release a cheque, so one made out to it would be stuck.
        if p.to == env.current_contract_address() {
            return Err(BatchError::InvalidRecipient);
        }
        sum += p.amount;
    }
    if sum > MAX_TOTAL {
        return Err(BatchError::TotalTooLarge);
    }
    if sum != total {
        return Err(BatchError::TotalMismatch);
    }
    Ok(())
}

impl From<Refusal> for BatchError {
    fn from(e: Refusal) -> Self {
        match e {
            Refusal::InvalidAmount => BatchError::InvalidAmount,
            Refusal::DueTooSoon => BatchError::DueTooSoon,
            Refusal::DueTooFar => BatchError::DueTooFar,
            Refusal::InvalidRecipient => BatchError::InvalidRecipient,
        }
    }
}

fn bump_instance(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_BUMP_THRESHOLD.min(max), max);
}
