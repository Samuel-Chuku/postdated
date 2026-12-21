# Postdated

Cheques that can't bounce and can be cashed early. Soroban contracts on Stellar testnet, a TypeScript SDK and services, and a try page. The protocol spec is `spec/postdated.md`; it is the source of truth for rules, errors and events.

## Working rules
- Conventional commits scoped by package, e.g. `feat(cheque): settle pays the current holder`.
- `tests/acceptance/` is approved. Change the code to pass it, never the tests. If a test looks wrong, stop and say why.
- Personal working rules live in `CLAUDE.local.md` (untracked).

## Commands
- `just build` builds all contracts (`stellar contract build`), then regenerates `packages/bindings`.
- `just test` runs contract unit tests, `tests/acceptance`, and `pnpm -r test`.
- `bash scripts/check.sh --fast` is what the Stop hook runs. `bash scripts/check.sh` adds mutation testing and the testnet end-to-end run (CI nightly).
- `just deploy testnet` deploys or upgrades and rewrites `deployments/testnet.json`. It is idempotent; rerun it after a testnet reset.
- `just try` runs the try page against `deployments/testnet.json`.
- `node scripts/gen.mjs` regenerates the README proof table, the try-page claims and `submission.md` from `proofs.json`. Never edit those generated blocks by hand.

## Gotchas
- soroban-sdk 30.1.0, target `wasm32v1-none` (`rustup target add wasm32v1-none`). Release profile: `opt-level = "z"`, `lto = true`, `panic = "abort"`.
- USDC is Circle's testnet asset `USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, 7 decimals. Get its contract id with `stellar contract id asset --asset <code:issuer> --network testnet`. A G-account needs a trustline before it can receive it, so the try page adds one right after Friendbot.
- When the pool supplies to Blend, the token transfer is a sub-call of Blend's `submit`. The pool's address auth does not cover it automatically: call `env.authorize_as_current_contract` with the `transfer(pool, blend_pool, amount)` invocation first.
- Blend v2: `b_rate` and `d_rate` have 12 decimals. Pool status 0 and 1 are active, 2 and 3 on ice, 4 and 5 frozen, 6 setup. Venue value = supply bTokens × `b_rate` / 1e12.
- `DAY_SECONDS` is 4 on testnet (the labelled demo clock) and 86400 on mainnet. Each contract takes it in its constructor, and `check.sh` fails if the cheque, pool and app values differ. Pricing scales with it, so quotes are identical at either value.
- Extend the TTL of each cheque entry to at least `due + 30 days` on every write and touch, so an unsettled cheque can't be archived before it pays.
- The pool must never iterate unbounded lists. Settling overdue cheques takes at most `max` per call (default 5); valuation uses the running sums in the spec.
- Circle's faucet needs a human, so the maintainer tops up the tap's USDC stash by hand. If the spike finds no bulk source of testnet USDC, the fallback is `tusd` (see the spec); then the bank-withdrawal step is dropped and the README must say so.
- The SDF test anchor (`testanchor.stellar.org`, SEP-24) supports Circle testnet USDC. Use `@stellar/typescript-wallet-sdk` for SEP-10 and SEP-24; the withdrawal form opens in a popup and takes test values.
- Testnet Friendbot works from the browser. Never put a secret key in the app bundle; the demo admin key lives only in the services container's env.

## Decisions (and why)
- The cheque contract has no admin and no pause: nobody can freeze or take cheque money, which is the core claim.
- The payer can never cancel; only the holder can release a cheque back. This is the try page's first refusal.
- Cheque money never goes to Blend. Only the pool's spare cash does, capped at `max_venue_bps` of its value, so a Blend failure can't make a cheque bounce.
- The pool checks Blend's status on chain before parking. A compromised guardian still can't deposit into an on-ice pool (the second refusal), and anyone can pull funds out once the venue isn't active.
- Pool cheques are valued with straight-line accrual, not at cost. Valuing at cost would let a saver deposit just before a settle and capture its gain.
- The fee is taken when a cheque is cashed, not at settlement, so savers' gains are simply face minus what the pool paid.
