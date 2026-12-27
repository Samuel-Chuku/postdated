import { StrKey } from "@stellar/stellar-sdk";

/** A Stellar account id (G…) with a valid checksum. Contracts (C…) can't be a cheque's payee in the app. */
export const isAccountId = (s: string): boolean => StrKey.isValidEd25519PublicKey(s.trim());
