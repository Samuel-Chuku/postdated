# Postdated

**A cheque that can't bounce, and that you can cash today for pennies.**

**Try it, no wallet and no sign-up:** https://postdated-cyan.vercel.app/try · **Film (under 3 minutes):** FILM_URL

A payer locks USDC on Stellar for a payment due later, so the money is provably there. The receiver can wait for the date, or tap **Cash now** and get paid in seconds at about 7% a year. Invoice factoring takes 1% to 5% a month and Fiverr's early payout 1% for two weeks. Savers fund the early payouts and earn the discount, fixed when each cheque is bought.

> Testnet only. Test money only. The contracts are not audited.

## Why this exists

A freelancer finishes December's work on the 1st and is told the invoice will be paid on the 30th. Two things can go wrong: the client never pays, and rent is due on the 15th. Today the fix for the second is expensive, and nothing fixes the first:

| Getting paid early | What it costs | As a yearly rate | Source |
|---|---|---|---|
| Invoice factoring | 1% to 5% per 30 days | about 38% at 3% | [NerdWallet](https://www.nerdwallet.com/business/loans/learn/invoice-factoring) |
| Fiverr Early Payout, 14-day hold | 1% of the amount | about 26% | [Lilach Bullock](https://www.lilachbullock.com/how-much-does-fiverr-take-fees-and-payouts/) |
| Employer-partnered wage advance | 3.18 dollar average fee | about 110% | [CFPB](https://www.consumerfinance.gov/data-research/research-reports/data-spotlight-developments-in-the-paycheck-advance-market/) |
| **Postdated Cash now** | **11.44 on 2,000 for 30 days** | **7%** | [the pricing in the spec](spec/postdated.md#pricing) |

Postdated fixes both. The payer can't take the money back once a cheque is written, so it can't bounce. And because the money is already locked, buying the cheque early carries no credit risk, so it can be cheap. The only thing a buyer waits for is the date.

## How it works

```
                write                             settle (on the due date, anyone can call it)
  Northwind ─────────────▶  cheque contract  ──────────────────────────────────────────▶  whoever holds it
  (payer)     locks 2,000   holds every         pays the face amount, exactly once           (Ada, or the pool)
                            open cheque's USDC
                                  │
                                  │ Cash now: Ada sells the cheque to the pool
                                  ▼
  savers ── deposit ──▶  Cash now pool  ── pays 1,988.56 now ──▶ Ada
         ◀─ withdraw ──   holds cheques,  ── fee 1.14 ──────────▶ treasury
          (+ discount)    earns 10.30 by the date
                                  │
                                  │ spare cash only, capped at half the pool
                                  ▼
                           Blend v2 lending pool, watched by the guardian
```

1. **Write.** Northwind Studio writes Ada a cheque for 2,000 USDC, due in 30 days. The 2,000 moves from Northwind into the cheque contract the moment it is written.
2. **Hold or Cash now.** Ada can wait for day 30, or sell the cheque to the Cash now pool today. For 2,000 due in 30 days at 7% a year she receives **1,988.56**; the pool pays a 1.14 fee to the treasury out of its discount.
3. **Settle.** On day 30 anyone can call `settle`. The contract pays the 2,000 to whoever holds the cheque: Ada if she waited, the pool if she cashed it. The pool's savers keep the **10.30** difference.
4. **Save.** Savers deposit USDC into the pool and get shares. Each cheque the pool holds gains value in a straight line until its date, so a saver who joins late can't take gains earned before they joined.
5. **Park spare cash.** The pool may lend out idle cash, never cheque money and never more than half its value, to a Blend v2 pool. A guardian service watches the venue every ledger and pulls the cash out the moment it stops being healthy; once the venue isn't active, anyone can pull it out.

The price is `face × YEAR × 10000 / (YEAR × 10000 + rate_bps × seconds_left)`, rounded in the pool's favour. The full rules, errors and events are in [spec/postdated.md](spec/postdated.md).

### What can't happen

These are the product's promises, each enforced on chain and each covered by a named test (see [Proofs](#proofs)):

- **The payer can't cancel.** The cheque contract has no cancel. Only the holder can release a cheque back to the payer; a payer who tries gets `NotHolder`.
- **Nobody can freeze or take cheque money.** The cheque contract has no admin, no pause and no upgrade path. USDC leaves it only through `settle` (to the holder) or `release` (to the payer, by the holder).
- **A cheque pays exactly once.** Open → Settled or Open → Released; nothing leaves either state.
- **A lending failure can't bounce a cheque.** Cheque money never leaves the cheque contract. Only the pool's spare cash is lent, capped at 50% of the pool, and the pool checks the venue's status on chain before it parks anything. A compromised guardian still can't park cash in a venue that is on ice.
- **Late savers can't skim.** Held cheques are valued by straight-line accrual, not at cost, so depositing just before a settlement earns nothing from it.
- **No unbounded loops.** Settling overdue cheques is capped per call and valuation uses running sums, so the pool's cost per call doesn't grow with its book.

### Why Stellar

- USDC is native on Stellar, and Soroban contracts can hold and move it directly, so a cheque is just a contract entry with money behind it.
- Fees are a fraction of a cent, which is what makes a 100 USDC cheque, or Cash now on a 25 USDC invoice, worth doing.
- Anchors connect USDC to bank accounts through SEP-24, so a freelancer paid in a cheque can end up with money in the bank.
- Blend gives the pool a place to earn on idle cash, with a status the pool can read on chain before trusting it.

## Try it

The try page runs the whole life of a cheque in a few minutes, in your browser, with no wallet. It makes three throwaway testnet accounts in your tab (their keys never leave it), funds them from Friendbot and our tap of Circle testnet USDC, and every step is a real testnet transaction you can open.

1. **Set up three accounts.** Northwind Studio pays, Ada is a freelancer, a saver funds Cash now.
2. **Northwind writes a cheque.** 2,000 USDC for December's work, due in 30 days. The money is locked now.
3. **Ada cashes it now.** The pool's quote appears; she sells the cheque and is paid in seconds.
4. **Northwind tries to cancel.** Refused on chain: Northwind isn't the holder.
5. **Run the clock.** The demo clock runs 1 day = 4 seconds, so 30 days pass in two minutes.
6. **Settle the cheque.** Anyone can; the contract pays whoever holds it.
7. **The saver withdraws.** Their deposit back, plus the discount the pool earned.
8. **The lending venue goes on ice.** Put it on ice yourself and watch the guardian pull the pool's cash out, then the pool refuse to put more in.
9. **Ada withdraws to a bank.** 10 USDC through SDF's test anchor: its own form, one payment, and its answer when the test bank is paid. You can finish without it.

The rest of the app reads the same contracts:

| Page | What it shows |
|---|---|
| `/` | The landing page, with a live cheque from testnet and a quote you can play with |
| `/try` | The guided story above |
| `/cheques`, `/cheques/:id` | Recent cheques on testnet; each cheque's permanent link, its transactions and what its holder can do |
| `/pool` | The pool's cash, its cheques by due date, where its spare cash sits, and a saver's deposit and withdraw |
| `/write` | Write a cheque to Ada or to any Stellar account that can hold USDC |
| `/proofs` | Every claim on this page, the command that checks it and its evidence |

A house bot keeps the app alive between visitors: every 10 minutes it writes two 100 USDC cheques, cashes one now, and settles anything overdue, so there is always a Locked, a Held-by-pool and a Paid cheque to look at.

## Proofs

Every public claim, the command that checks it and the evidence. Generated from [proofs.json](proofs.json); the same table is on the app's `/proofs` page.

<!-- proofs:start (generated by scripts/gen.mjs; do not edit) -->
| Claim | Check it yourself | Evidence |
|---|---|---|
| A cheque's USDC is locked on chain the moment it is written | `cargo test -p postdated-acceptance write_locks_the_exact_amount` | `write_locks_the_exact_amount_and_numbers_cheques_from_one` |
| The payer can't cancel a cheque; only its holder can release it | `cargo test -p postdated-acceptance payer_cannot_cancel_a_cheque` | `payer_cannot_cancel_a_cheque` |
| A 2,000 USDC cheque due in 30 days cashes for 1,988.56 at 7% a year | `cargo test -p postdated-acceptance quote_matches_the_spec_test_vector` | `quote_matches_the_spec_test_vector` |
| A cheque pays exactly once, to whoever holds it on the due date | `cargo test -p postdated-acceptance settle_pays_the_current_holder_exactly_once` | `settle_pays_the_current_holder_exactly_once` |
| Across 300 random actions, the cheque contract always holds exactly the sum of open cheques | `cargo test -p postdated-acceptance balance_equals_open_cheques` | `balance_equals_open_cheques_over_random_actions` |
| A saver who joins half-way through can't take the gain earned before they joined | `cargo test -p postdated-acceptance late_depositor_does_not_capture_earlier_accrual` | `late_depositor_does_not_capture_earlier_accrual` |
| The pool refuses to put money into a Blend pool that is on ice, even when the guardian asks | `cargo test -p postdated-acceptance parking_in_a_venue_that_is_on_ice_is_refused` | `parking_in_a_venue_that_is_on_ice_is_refused` |
| On testnet, the guardian pulled the pool's cash out of a Blend v2 pool (Blend's own contracts, deployed by us) within one ledger of it going on ice | `just demo-guardian` | [tx 8e3afaf8…](https://stellar.expert/explorer/testnet/tx/8e3afaf82ac847e3677f75838c466259a192b396e77cc226f6d6096f09e50bcd) |
| Cash now ends in a bank withdrawal through SDF's test anchor (SEP-24) | `pnpm --filter @postdated/e2e test:anchor` | [tx cacb8904…](https://stellar.expert/explorer/testnet/tx/cacb89047a7cb58dc2c52c5671e531205f001ebf00a06b6e26b247b9a16e77c4) · [docs/bank-trace.json](docs/bank-trace.json) |
| The whole life of a cheque runs on testnet: write, refused cancel, cash now, settle, saver withdraws | `pnpm --filter @postdated/e2e test:testnet` | [docs/demo-trace.json](docs/demo-trace.json) |
| At least 300 contract tests, each named for the attack it refuses | `cargo test --workspace -- --list | grep -c ': test'` | pending |
| On 20 Dec 2026, one account owed 95% of all Blend debt ($11.77M of $12.34M) | `Method and figures in docs/research/blend-2026-12-20.md` | [docs/research/blend-2026-12-20.md](docs/research/blend-2026-12-20.md) |
<!-- proofs:end -->

## Deployments

<!-- deployments:start (generated by scripts/gen.mjs; do not edit) -->
Network: testnet, demo clock: 1 day = 4 s. Updated 2026-12-27T08:26:07Z.

| Contract | Id | Wasm |
|---|---|---|
| cheque | [`CDI66HWGMCB36EYRYCFED4XZUZZRXPPBNAGKIRRPV324Q2LXZET6KFTJ`](https://stellar.expert/explorer/testnet/contract/CDI66HWGMCB36EYRYCFED4XZUZZRXPPBNAGKIRRPV324Q2LXZET6KFTJ) | `a1dfbbcaf7a2…` |
| pool | [`CABKKM77SUFHJYOOWC3XW54OQHZZ5DPEQKUZR3R5YRDW4JGGGMYZ7CVT`](https://stellar.expert/explorer/testnet/contract/CABKKM77SUFHJYOOWC3XW54OQHZZ5DPEQKUZR3R5YRDW4JGGGMYZ7CVT) | `6cda1106f977…` |
| tap | [`CB7XU3HYL44JYXAE3R7NJ76X3SIE3NG7VX45NUBZIDXJ5UMWBIK26K3L`](https://stellar.expert/explorer/testnet/contract/CB7XU3HYL44JYXAE3R7NJ76X3SIE3NG7VX45NUBZIDXJ5UMWBIK26K3L) | `1f1cb6c07afc…` |
| venue (blend) | [`CCMWNPBPIMLAJ7J3WUDQPFQ2JILUOQZAZC5A4PW55RPCBCSQMPU5JYVK`](https://stellar.expert/explorer/testnet/contract/CCMWNPBPIMLAJ7J3WUDQPFQ2JILUOQZAZC5A4PW55RPCBCSQMPU5JYVK) | `a41fc53d6753…` |
| USDC (USDC, Circle testnet) | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) | |
<!-- deployments:end -->

## Architecture

| Part | Path | What it does |
|---|---|---|
| Cheque contract | [contracts/cheque](contracts/cheque) | Holds every open cheque's USDC. `write`, `transfer`, `settle`, `release`. No admin. |
| Pool contract | [contracts/pool](contracts/pool) | Savers' shares, Cash now pricing, held cheques with straight-line accrual, parking spare cash in the venue |
| Tap contract | [contracts/tap](contracts/tap) | Gives each new try-page account test USDC, once per address, with a daily cap |
| Mock venue | [contracts/mock-venue](contracts/mock-venue) | Blend v2's `submit`, `get_positions`, `get_config` and `get_reserve`, with a status we can set. A test double: on testnet the pool uses a real Blend v2 pool (see below) |
| Acceptance tests | [tests/acceptance](tests/acceptance) | The spec's rules as tests, written before the contracts |
| SDK | [packages/sdk](packages/sdk) | TypeScript client: typed errors, pricing, quotes, recent cheques from events, the demo accounts flow |
| Bindings | [packages/bindings](packages/bindings) | Generated from the contracts' wasm by `just build`; a check fails if they drift |
| Services | [packages/services](packages/services) | The guardian, the house bot and a rate-limited demo admin, in one container |
| App | [apps/try](apps/try) | React and Vite. The landing page, the try page and the app pages, in five languages |
| End to end | [tests/e2e](tests/e2e) | The whole life of a cheque on testnet, and the guardian's exit |

Every figure in the app is read from the chain, or labelled as a specimen when testnet doesn't answer. The services are optional: if they are down, cheques still settle (anyone can call `settle`), and only the guardian's parking and the "put on ice" button stop.

## Build, test and run

You need Rust with the `wasm32v1-none` target, the Stellar CLI, Node 22, pnpm and [just](https://github.com/casey/just).

```bash
rustup target add wasm32v1-none
pnpm install
just build          # contracts, then the TypeScript bindings
just test           # contract, acceptance and TypeScript tests
just try            # the app on localhost, against deployments/testnet.json
bash scripts/check.sh --fast
```

`bash scripts/check.sh --fast` is what runs on every push: formatting, clippy, every test, and drift checks that fail if the bindings, the error lists, the demo clock, the env vars or the generated tables fall out of step with the code. The nightly run adds mutation testing and the testnet end-to-end run, which rewrites [docs/demo-trace.json](docs/demo-trace.json).

To run the services yourself, copy `.env.example` to `.env`, fill in the keys, and run `just services`. `just deploy testnet` deploys or upgrades every contract and rewrites `deployments/testnet.json`; it is safe to rerun after a testnet reset. It keeps the recorded Blend pool while that is live; without one, set `VENUE_ID` to a Blend v2 pool, or it deploys the mock venue and labels it as a mock.

## Honest limitations

- **Testnet only, not audited.** Tests and mutation testing are not an audit. Mainnet would need one, and real keys behind the pool's admin and guardian roles (today they are single testnet keys).
- **The Blend pool is our own deployment.** It runs Blend v2's published pool contract, unmodified (its wasm hash under [Deployments](#deployments) is `lendingPoolV2` in [Blend's own list](https://github.com/blend-capital/blend-utils/blob/main/testnet.contracts.json)), created through a pool factory and backstop we also deployed from Blend's published wasm. We run it ourselves because the demo has to put it on ice on demand, which only a pool's admin can do, and because activating a pool on Blend's official testnet deployment needs more test BLND than its faucet gives. Its backstop deposit is a test token we issued. Nobody borrows from it, so the parked cash earns no interest today.
- **The demo clock.** On testnet one day is 4 seconds, so a 30-day cheque settles in two minutes. Each contract takes the day length at deploy (86,400 on mainnet), and prices are identical at either value.
- **The bank is a test bank.** The last step runs a real SEP-24 withdrawal against SDF's test anchor, which takes at most 10 USDC at a time and pays no real bank. A live product would need an agreement with a licensed anchor.
- **No standalone keeper.** Settling is permissionless and the house bot settles overdue pool cheques every 10 minutes; a cheque held by a person is settled when anyone calls `settle`.
- **The tap is restocked by hand.** New accounts get test USDC from our tap, which we refill from testnet liquidity.
- **One borrower.** Blend's lending on Stellar today is concentrated: on 20 Dec 2026 one account owed 95% of all Blend debt ([our numbers](docs/research/blend-2026-12-20.md)). That is why the pool lends only spare cash, caps it at half, and leaves as soon as a venue stops being active.
