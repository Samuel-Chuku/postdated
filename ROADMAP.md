# Roadmap

Postdated runs on Stellar testnet today, with test money, and it isn't audited. These are plans, not promises.

Postdated is built to keep running after judging. The path to mainnet uses the programmes Stellar already runs for teams that ship.

## The steps

1. **January 2027: funding and audit.** Apply to the [SCF Build Award](https://stellar.gitbook.io/scf-handbook/scf-awards/build-award), which funds teams in milestones to bring projects to mainnet. SCF-funded financial protocols can then apply to the [Soroban Security Audit Bank](https://stellar.org/grants-and-funding/soroban-audit-bank). The contracts freeze for the audit, and we publish the threat model.
2. **Q1 2027: mainnet beta, with limits.** Audited contracts, Circle USDC, multisig behind the admin and Guardian keys, cheques capped at 5,000 USDC and the pool at 100,000 USDC. The Guardian agent lends only to a public Blend pool that passes its rules.
3. **Q2 2027: distribution.** The SDK on npm, "request a Postdated payment" links that any freelancer can send a client, and an integration for the Stellar Disbursement Platform so its hosts can send postdated payouts. First design partners: one marketplace and one payroll app.
4. **Q2 to Q3 2027: real cash-out.** A licensed anchor partner, so Cash now ends in a local bank account where freelancers earn in dollars and spend in local currency.
5. **After that: an open standard.** A SEP proposal so any Stellar wallet can show, hold and cash a Postdated cheque, followed by EURC cheques and cheques as collateral.

## What won't change

- The cheque contract stays without an admin, a pause or an upgrade.
- No token. Yield comes from real payments only.
- Testnet until audited, and limits on mainnet until the numbers earn their removal.
- Every public claim keeps its command on the proofs page.
