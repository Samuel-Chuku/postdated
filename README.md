<p align="center">
  <a href="https://postdated-cyan.vercel.app/try"><img src="docs/images/banner.jpg" alt="Postdated: cheques that can't bounce. A 2,000 USDC cheque to Ada, locked on Stellar testnet." width="100%"></a>
</p>

<p align="center">
  <a href="https://github.com/Samuel-Chuku/postdated/actions/workflows/check.yml"><img src="https://github.com/Samuel-Chuku/postdated/actions/workflows/check.yml/badge.svg?branch=main" alt="check workflow status"></a>
  <img src="https://img.shields.io/badge/Stellar-testnet-0E4A3A" alt="Stellar testnet">
  <img src="https://img.shields.io/badge/contracts-Soroban-0E4A3A" alt="Soroban contracts">
  <img src="https://img.shields.io/badge/money-test%20USDC%20only-F2A65A" alt="Test USDC only">
</p>

<h3 align="center"><a href="https://youtu.be/6beL3K7HDlw">Watch the 3-minute film</a> · <a href="https://postdated-cyan.vercel.app/try">Try it in your browser</a> · <a href="ROADMAP.md">Roadmap</a></h3>
<p align="center">To try it you need no wallet and no sign-up. It takes about five minutes.</p>

# Postdated

**A cheque that can't bounce, and that you can cash today for pennies.**

A freelancer finishes December's work on the 1st and is told the invoice will be paid on the 30th. Two things can go wrong: the client never pays, and rent is due on the 15th.

**Postdated fixes both.** The payer locks USDC on Stellar when they write the cheque, so the money is provably there and they can't take it back. The receiver waits for the date, or taps **Cash now** and is paid in seconds at about 7% a year. Savers fund those early payouts and earn the discount.

**It isn't only an escrow.** An escrow holds money until a date; here the locked money is useful from day one. And an autonomous [Guardian agent](#the-guardian-agent) looks after the savers' spare cash: it lends it on Blend, checks Blend every few seconds, and pulls it back when Blend stops being active. The contracts limit what it can do, so even a stolen agent key can't touch a cheque.

It can be that cheap because the money is already locked. Whoever buys the cheque early isn't betting on the client paying, only waiting for a date.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/cost-dark.png">
  <img src="docs/images/cost.png" alt="Bar chart of what it costs to be paid early, as a simple yearly rate: employer wage advance about 110%, invoice factoring about 38%, Fiverr Early Payout about 26%, Postdated Cash now 7%." width="100%">
</picture>

<sub>Sources: wage advance, <a href="https://www.consumerfinance.gov/data-research/research-reports/data-spotlight-developments-in-the-paycheck-advance-market/">CFPB</a> · factoring, <a href="https://www.nerdwallet.com/business/loans/learn/invoice-factoring">NerdWallet</a> · Fiverr, <a href="https://www.lilachbullock.com/how-much-does-fiverr-take-fees-and-payouts/">Lilach Bullock</a> · Cash now, <a href="spec/postdated.md#pricing">the pricing in our spec</a></sub>

> Testnet only. Test money only. The contracts are not audited.

**Contents:** [Test it](#test-it) · [How it works](#how-it-works) · [The Guardian agent](#the-guardian-agent) · [What can't happen](#what-cant-happen) · [The app](#the-app) · [Proofs](#proofs) · [Deployments](#deployments) · [Architecture](#architecture) · [Build and run](#build-and-run) · [Limitations](#honest-limitations)

## Test it

| | Where | Time | You need |
|---|---|---|---|
| **1** | [On the site](#1-on-the-site): play all three sides of a cheque | about 5 min | a browser |
| **2** | [Ask the live contracts](#2-ask-the-live-contracts): try to cancel someone's cheque | 1 min | the Stellar CLI |
| **3** | [Run the tests](#3-run-the-tests): contracts, then the whole story on testnet | 2 to 5 min | Rust, Node and pnpm |

### 1. On the site

### **[postdated-cyan.vercel.app/try](https://postdated-cyan.vercel.app/try)**

The page makes three throwaway testnet accounts in your tab (their keys never leave it) and gives them test money. Each step that moves money is a real testnet transaction you can open.

| Step | What you do | What to look for |
|---|---|---|
| 1 | **Set up three accounts** | Northwind Studio pays, Ada is a freelancer, a saver funds Cash now |
| 2 | **Northwind writes a cheque** | 2,000 USDC leaves Northwind and is locked, due in 30 days |
| 3 | **Ada cashes it now** | The quote, then the money in her account in seconds |
| 4 | **Northwind tries to cancel** | **Refused.** Northwind isn't the holder |
| 5 | **Run the clock** | One day takes 4 seconds, so 30 days pass in two minutes |
| 6 | **Settle the cheque** | The contract pays whoever holds it. Anyone can press this |
| 7 | **The saver withdraws** | Their deposit, plus the discount the pool earned |
| 8 | **Safety drill: what if Blend gets into trouble?** | You set off Blend's warning state. The Guardian agent brings the savers' cash back, and the pool **refuses** to put more in |
| 9 | **Ada withdraws to a bank** | 10 USDC through SDF's test anchor. Any test details will do, or skip it |

<table>
  <tr>
    <td width="50%"><img src="docs/images/step-cash.png" alt="Step 3: the quote. Face value 2,000.00, discount 10.97, Ada receives 1,989.03 now."><br><b>Step 3.</b> Ada's quote, a day after the cheque was written</td>
    <td width="50%"><img src="docs/images/step-refused.png" alt="After step 4: refused by the contract, error 5, NotHolder. The 2,000 stays locked until day 30."><br><b>Step 4.</b> The payer tries to cancel, and can't</td>
  </tr>
  <tr>
    <td><img src="docs/images/step-ice.png" alt="Step 8, the safety drill: Blend is on ice, 7,324.00 USDC brought back to the pool, putting more in refused. Below, the Guardian agent's heartbeat, and all the cash is back in the pool."><br><b>Step 8.</b> The drill: Blend goes on ice, and the savers' cash comes home</td>
    <td><img src="docs/images/step-bank.png" alt="Step 9: signed in to the anchor, form filled in, 10.00 USDC sent, completed with 9.00 paid out after the fee."><br><b>Step 9.</b> From a cheque to a (test) bank</td>
  </tr>
</table>

**Or use your own wallet.** Press **Connect wallet** on the Cheques, Pool or Write page, with [Varial](https://varialwallet.com/) (formerly Freighter) set to Testnet. **Set up wallet** gets you test XLM and test USDC, then you can write, cash and save as yourself. You approve every transaction in the wallet, and your key never leaves it.

### 2. Ask the live contracts

No key and no clone: these only simulate a call, so nothing is signed or sent. You need the [Stellar CLI](https://developers.stellar.org/docs/tools/cli).

**Read a cheque.** Number 665 is the one in [our film](https://youtu.be/6beL3K7HDlw). Its `status` is 1, which means paid:

```bash
stellar contract invoke --network testnet --send=no \
  --source-account GDKQJXJXCNOULKKSTSNCSRKZIB65LQU3YF7PWSALJF4SC2JJTC6YCTXC \
  --id CDI66HWGMCB36EYRYCFED4XZUZZRXPPBNAGKIRRPV324Q2LXZET6KFTJ \
  -- get --id 665
```

**Try to cancel one.** Pick any cheque marked Locked on [the cheques page](https://postdated-cyan.vercel.app/cheques), run the command above with its number, and copy its `payer`. Then ask for the money back as that payer:

```bash
stellar contract invoke --network testnet --send=no \
  --source-account PAYER \
  --id CDI66HWGMCB36EYRYCFED4XZUZZRXPPBNAGKIRRPV324Q2LXZET6KFTJ \
  -- release --id NUMBER --holder PAYER
```

The contract answers `Error(Contract, #5)`, which is [`NotHolder`](spec/postdated.md). House cheques fall due about 12 minutes after they are written; after that the answer is `#8` (`PastDue`) or `#6` (`NotOpen`) instead.

**Read the pool's books:** its cash, the cheques it holds and what is parked in Blend, in units of 0.0000001 USDC.

```bash
stellar contract invoke --network testnet --send=no \
  --source-account GDKQJXJXCNOULKKSTSNCSRKZIB65LQU3YF7PWSALJF4SC2JJTC6YCTXC \
  --id CABKKM77SUFHJYOOWC3XW54OQHZZ5DPEQKUZR3R5YRDW4JGGGMYZ7CVT \
  -- state
```

### 3. Run the tests

```bash
git clone https://github.com/Samuel-Chuku/postdated.git
cd postdated
cargo test -p postdated-acceptance
```

That runs the spec's rules, written as tests before the contracts were. It needs only [Rust](https://rustup.rs). To go further:

| Run this | What it checks | Needs |
|---|---|---|
| `cargo test --workspace` | All 239 contract tests, including attacks on each function | Rust |
| `pnpm install`, then `pnpm -r test` | The SDK, services and app, including the spec's price example, which the contract is tested against too | Node 22, pnpm |
| `pnpm --filter @postdated/e2e test:testnet` | A whole cheque on testnet with fresh accounts: write, refused cancel, cash now, settle, withdraw | `pnpm install` |
| `pnpm --filter @postdated/e2e example` | The [SDK example](#use-it-in-your-app): a cheque written, a refused cancel, cash now | `pnpm install` |
| `TRY_URL=https://postdated-cyan.vercel.app pnpm --filter @postdated/e2e test:request` | Two browsers on the live site: a freelancer sends a request link, the client pays it, the freelancer cashes the cheque | `pnpm install`, Chrome |
| `pnpm --filter @postdated/e2e test:team` | One signature writes 20 cheques, and the contract refuses 21 | `pnpm install` |
| `TRY_URL=https://postdated-cyan.vercel.app pnpm --filter @postdated/e2e test:team-page` | A visitor pastes a list on the live site and pays everyone on it | `pnpm install`, Chrome |
| `pnpm --filter @postdated/e2e test:anchor` | Cash now, then a bank withdrawal through SDF's test anchor | `pnpm install` |
| `SERVICES_URL=https://api-postdated.hirving.dev just demo-guardian` | Puts our Blend pool on ice and times the Guardian agent's exit | `pnpm install`, [just](https://github.com/casey/just) |

None of these needs a key or an `.env` file. The last seven use the public testnet, so a slow answer from it can fail a run; run it again. [Proofs](#proofs) lists the command for each single claim.

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.png">
  <img src="docs/images/flow.png" alt="Money flow. 1: Northwind writes a cheque and 2,000 USDC is locked in the cheque contract. 2: Ada sells it to the Cash now pool, which pays her 1,988.56 today. 3: on day 30 anyone can settle it and the contract pays whoever holds it. 4: savers deposit into the pool and withdraw with their gain. 5: the pool parks spare cash in a Blend v2 pool that the Guardian agent watches." width="100%">
</picture>

1. **Write.** Northwind Studio writes Ada a cheque for 2,000 USDC, due in 30 days. The money moves into the cheque contract at that moment.
2. **Cash now, or wait.** Ada can wait for day 30, or sell the cheque to the pool today for **1,988.56**. The price is worked out on chain at 7% a year.
3. **Settle.** On day 30 anyone can call `settle`. The contract pays 2,000 to whoever holds the cheque: Ada if she waited, the pool if she cashed it.
4. **Save.** Savers own shares of the pool. Of the 11.44 discount they keep **10.30**, and 1.14 is the protocol fee. A held cheque gains value in a straight line until its date, so someone who joins late can't take gains made before them.
5. **Park spare cash.** The pool may lend idle cash, never cheque money, to a Blend v2 pool, and its contract refuses a loan that would take the lent share past half the pool. The [Guardian agent](#the-guardian-agent) makes those loans and pulls the cash out when Blend stops being active. If the agent is down, anyone can.

### The life of a cheque

<img src="docs/images/states.png" alt="Four states of one cheque: Draft, not on chain; Locked, with 2,000 USDC in the contract; Held by the pool, after Ada cashed it for 1,990.46; and Paid, with its settlement transaction." width="100%">

<sub>Cheque 356 on testnet, from one run of the try page.</sub>

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Open: write (locks the USDC)
    Open --> Open: transfer, or Cash now (new holder)
    Open --> Settled: settle (due date reached, by anyone)
    Open --> Released: release (before the due date, by the holder)
    Settled --> [*]: the holder is paid
    Released --> [*]: the payer is repaid
```

There is no arrow for the payer. Once a cheque is written, only its holder or its date can move it.

<details>
<summary><b>How the price is worked out</b></summary>

`price = face × YEAR × 10000 / (YEAR × 10000 + rate_bps × seconds_left)`, rounded in the pool's favour.

For 2,000 USDC due in 30 days at 700 basis points that is 1,988.56. The fee is a tenth of the discount and is taken when the cheque is cashed, not when it settles. The full rules, errors and events are in [spec/postdated.md](spec/postdated.md).

</details>

### Why Stellar

- **USDC is native**, and Soroban contracts hold and move it directly, so a cheque is a contract entry with money behind it.
- **Fees are a fraction of a cent**, which makes Cash now worth doing on a 25 USDC invoice.
- **Anchors reach bank accounts** through SEP-24, so a freelancer paid by cheque can end up with money in the bank.
- **Blend** gives the pool somewhere to lend idle cash, with a status the pool can read on chain before trusting it.
- **A contract can have no owner.** The cheque contract has no admin key and can't be upgraded, so "nobody can take your cheque" is something you can check in its code. The pool, which holds savers' money and not cheques, does have an admin.
- **Companies already pay many people at once here**, with SDF's open-source [Stellar Disbursement Platform](https://developers.stellar.org/docs/platforms/stellar-disbursement-platform). It is a natural place to write a month's cheques from. Postdated already writes 20 cheques with one signature, but isn't connected to it yet.

### How Postdated earns

The protocol takes **10% of each discount**, when a cheque is cashed early. On 2,000 USDC cashed 30 days ahead, the discount is 11.44: savers keep 10.30 and Postdated earns 1.14. Writing a cheque, waiting for its date and settling it carry no Postdated fee. There is no token.

## The Guardian agent

<p align="center">
  <img src="docs/images/agent.png" alt="The Guardian agent during a real drill on the pool page. Its heartbeat shows one blip per check. Blend is on ice with 0.00 USDC lent, all 12,064.07 USDC of the pool's cash is back in the pool 5 seconds later, and a timer shows when Blend becomes active again." width="80%">
</p>

<p align="center"><sub>A real drill on testnet: Blend goes on ice, and one ledger later the savers' cash is home.</sub></p>

An autonomous on-chain agent. Nobody presses a button for it: every few seconds it reads Blend and the pool, decides, and signs its own transaction if one is needed.

| It sees | It does |
|---|---|
| Blend is active and the pool has more than 20% of its value in cash | Lends the spare part, up to the contract's limit |
| Blend is on ice or frozen | Pulls everything back |
| Over 95% of Blend's money is borrowed, three checks in a row | Pulls everything back, before it gets hard to leave |
| Savers withdrew, so more than half of the pool is now lent | Brings back the part over half |
| The pool's cash falls under 10% of its value | Brings back enough to reach 20% |

**It's an agent you don't have to trust.** Its rules are fixed and public ([guardian-rules.ts](packages/services/src/guardian-rules.ts)), with no AI model guessing with savers' money, and the pool contract limits it whatever it decides:

- It can move cash only between the pool and that one Blend pool. There is no path to its own account.
- It can't lend while Blend isn't active, or when that would take the lent share past half the pool.
- It has no access to cheques. Their money is in another contract, which has no agent and no admin.
- If it stops, cheques still pay, and anyone can pull the cash back once Blend isn't active.

**See it work:** the [pool page](https://postdated-cyan.vercel.app/pool#agent) shows its heartbeat, every drill of the last 7 days with its transactions, and a button that puts our Blend pool on ice for real. In the drill we recorded, the cash was back one ledger later ([transaction](https://stellar.expert/explorer/testnet/tx/8e3afaf82ac847e3677f75838c466259a192b396e77cc226f6d6096f09e50bcd)).

## What can't happen

The product's promises, each enforced on chain:

| Promise | How the contracts keep it |
|---|---|
| **The payer can't cancel** | There is no cancel. Only the holder can release a cheque back; a payer who tries gets `NotHolder` |
| **Nobody can freeze or take cheque money** | The cheque contract has no admin, no pause and no upgrade path. USDC leaves only through `settle` or `release` |
| **A cheque can't pay twice** | Open → Settled or Open → Released. Nothing leaves either state |
| **A lending failure can't bounce a cheque** | Cheque money never leaves the cheque contract. Only the pool's spare cash is lent, and no loan may take the lent share past half |
| **A stolen agent key can't park cash in a frozen venue** | The pool itself reads the venue's status before every deposit |
| **Late savers can't skim** | Held cheques are valued by straight-line accrual, not at cost |
| **A team payment can't half happen, or run away** | One call writes at most 20 cheques, 10,000 USDC each and 50,000 in all, and the total must match what the payer signed. One refusal undoes them all. The limits are compiled in and the contract has no admin |
| **The pool can't grow too big to use** | Settling is capped per call and valuation uses running sums, so there are no unbounded loops |

## The app

<img src="docs/images/pages.jpg" alt="The pool page with its cash, cheques by due date and the Guardian agent's live card; the list of recent cheques on testnet; and the try page on a phone." width="100%">

| Page | What it shows |
|---|---|
| [`/`](https://postdated-cyan.vercel.app/) | A live cheque from testnet and a quote you can play with |
| [`/try`](https://postdated-cyan.vercel.app/try) | The guided story in nine steps, paying one person or several |
| [`/cheques`](https://postdated-cyan.vercel.app/cheques) | Recent cheques. Each has a permanent page with its transactions and what its holder can do |
| [`/pool`](https://postdated-cyan.vercel.app/pool) | The pool's cash, its cheques by due date, where spare cash sits, and a saver's deposit and withdraw |
| [`/write`](https://postdated-cyan.vercel.app/write) | Write a cheque to Ada, or to any Stellar account that can hold USDC. Pick [Several people](https://postdated-cyan.vercel.app/write?pay=many) to pay up to 20 with one signature |
| [`/request`](https://postdated-cyan.vercel.app/request) | Ask to be paid: make a link that opens a filled-in cheque for your client to sign, then watch it arrive |
| [`/proofs`](https://postdated-cyan.vercel.app/proofs) | Every claim below, with its command and evidence |

**Ask to be paid.** Ada makes a link, her client opens a cheque already filled in, and it appears on her page once it's written:

<img src="docs/images/request.jpg" alt="Three screens. Ada asks for 250 USDC and copies a link; her client's phone opens the same request, ready to write; Ada's page shows cheque 786, locked for her." width="100%">

<sub>Cheque 786 on testnet, from one run on the live site.</sub>

**Pay a team.** On the Write page, pick Several people and paste a list from a spreadsheet. Each line has its own amount and date. Sign once, and each person chooses for themselves: wait for the date, or cash now.

<img src="docs/images/team.jpg" alt="Two screens. A pasted list of three payments of 250, 350 and 450.50 USDC, ready to write; then the three cheques, each with its own number, and one of them shown locked." width="100%">

The app is in English, Spanish, French, Portuguese and German. Its live figures are read from the chain, or labelled as a specimen when testnet doesn't answer. Every 10 minutes a house bot writes two 100 USDC cheques, cashes one and settles what is due, so there is always something to look at.

## Use it in your app

A marketplace or payroll app can write and cash cheques with the [TypeScript SDK](packages/sdk). `payer` and `receiver` are signers: a key, or a connected wallet.

```ts
const pd = new Postdated(networkFrom(deployments));

// Lock 250 USDC for someone, payable in 90 days.
const due = await pd.dueIn(90);
const written = await pd.write(payer, { to: receiver.publicKey(), amount: usdc("250"), due, memo: "Invoice 12" });

// They cash it now, for at least what the pool just quoted.
const { price } = await pd.quote(written.value);
const cashed = await pd.cashNow(receiver, written.value, price);
```

To pay many people at once, pass a list to `pd.writeAll(payer, payments)`: one signature, up to 20 cheques, all or none.

The [whole example](tests/e2e/src/pay-by-cheque.ts) runs on testnet with fresh accounts: `pnpm --filter @postdated/e2e example`. The SDK isn't on npm yet, so use it from this repo.

## Proofs

Every public claim, the command that checks it and the evidence. Generated from [proofs.json](proofs.json); the same table is on the app's `/proofs` page.

<!-- proofs:start (generated by scripts/gen.mjs; do not edit) -->
| Claim | Check it yourself | Evidence |
|---|---|---|
| A cheque's USDC is locked on chain the moment it is written | `cargo test -p postdated-acceptance write_locks_the_exact_amount` | [the test](tests/acceptance/tests/cheque.rs#L10) |
| The payer can't cancel a cheque; only its holder can release it | `cargo test -p postdated-acceptance payer_cannot_cancel_a_cheque` | [the test](tests/acceptance/tests/cheque.rs#L68) |
| A 2,000 USDC cheque due in 30 days cashes for 1,988.56 at 7% a year | `cargo test -p postdated-acceptance quote_matches_the_spec_test_vector` | [the test](tests/acceptance/tests/pool.rs#L13) |
| A cheque pays exactly once, to whoever holds it on the due date | `cargo test -p postdated-acceptance settle_pays_the_current_holder_exactly_once` | [the test](tests/acceptance/tests/cheque.rs#L108) |
| Across 300 random actions, the cheque contract always holds exactly the sum of open cheques | `cargo test -p postdated-acceptance balance_equals_open_cheques` | [the test](tests/acceptance/tests/cheque.rs#L156) |
| A saver who joins half-way through can't take the gain earned before they joined | `cargo test -p postdated-acceptance late_depositor_does_not_capture_earlier_accrual` | [the test](tests/acceptance/tests/pool.rs#L112) |
| The pool refuses to put money into a Blend pool that is on ice, even when the Guardian agent asks | `cargo test -p postdated-acceptance parking_in_a_venue_that_is_on_ice_is_refused` | [the test](tests/acceptance/tests/pool.rs#L147) |
| On testnet, the Guardian agent pulled the pool's cash out of a Blend v2 pool (Blend's own contracts, deployed by us) within one ledger of it going on ice | `just demo-guardian` | [tx 8e3afaf8…](https://stellar.expert/explorer/testnet/tx/8e3afaf82ac847e3677f75838c466259a192b396e77cc226f6d6096f09e50bcd) |
| Cash now ends in a bank withdrawal through SDF's test anchor (SEP-24) | `pnpm --filter @postdated/e2e test:anchor` | [tx cacb8904…](https://stellar.expert/explorer/testnet/tx/cacb89047a7cb58dc2c52c5671e531205f001ebf00a06b6e26b247b9a16e77c4) · [docs/bank-trace.json](docs/bank-trace.json) |
| The whole life of a cheque runs on testnet: write, refused cancel, cash now, settle, saver withdraws | `pnpm --filter @postdated/e2e test:testnet` | [docs/demo-trace.json](docs/demo-trace.json) |
| One signature pays a team: 20 cheques in one transaction, and the contract refuses a 21st | `pnpm --filter @postdated/e2e test:team` | [tx 843a290c…](https://stellar.expert/explorer/testnet/tx/843a290c24e79b37596711d605e2e168a871a63392c8b9d8c1b2225259864fdc) |
| 239 contract tests: what must work, and what must be refused | `cargo test --workspace -- --list \| grep -c ': test'` | [contracts](contracts) |
| On 20 Dec 2026, one account owed 95% of all Blend debt ($11.77M of $12.34M) | `Method and figures in docs/research/blend-2026-12-20.md` | [docs/research/blend-2026-12-20.md](docs/research/blend-2026-12-20.md) |
<!-- proofs:end -->

## Deployments

<!-- deployments:start (generated by scripts/gen.mjs; do not edit) -->
Network: testnet, demo clock: 1 day = 4 s. Updated 2027-01-01T02:34:39Z.

| Contract | Id | Wasm |
|---|---|---|
| cheque | [`CDI66HWGMCB36EYRYCFED4XZUZZRXPPBNAGKIRRPV324Q2LXZET6KFTJ`](https://stellar.expert/explorer/testnet/contract/CDI66HWGMCB36EYRYCFED4XZUZZRXPPBNAGKIRRPV324Q2LXZET6KFTJ) | `a1dfbbcaf7a2…` |
| pool | [`CABKKM77SUFHJYOOWC3XW54OQHZZ5DPEQKUZR3R5YRDW4JGGGMYZ7CVT`](https://stellar.expert/explorer/testnet/contract/CABKKM77SUFHJYOOWC3XW54OQHZZ5DPEQKUZR3R5YRDW4JGGGMYZ7CVT) | `6cda1106f977…` |
| tap | [`CB7XU3HYL44JYXAE3R7NJ76X3SIE3NG7VX45NUBZIDXJ5UMWBIK26K3L`](https://stellar.expert/explorer/testnet/contract/CB7XU3HYL44JYXAE3R7NJ76X3SIE3NG7VX45NUBZIDXJ5UMWBIK26K3L) | `1f1cb6c07afc…` |
| venue (blend) | [`CCMWNPBPIMLAJ7J3WUDQPFQ2JILUOQZAZC5A4PW55RPCBCSQMPU5JYVK`](https://stellar.expert/explorer/testnet/contract/CCMWNPBPIMLAJ7J3WUDQPFQ2JILUOQZAZC5A4PW55RPCBCSQMPU5JYVK) | `a41fc53d6753…` |
| batch | [`CCL2LCIB2AONWEE6SHRU2BLSSZRTECVVASLM3DUMC76CMFSXKQJ6TNNK`](https://stellar.expert/explorer/testnet/contract/CCL2LCIB2AONWEE6SHRU2BLSSZRTECVVASLM3DUMC76CMFSXKQJ6TNNK) | `5d873165cd5e…` |
| allowance | [`CCCLPU4PTBHWI62KX6KXVYUQCFPOBZWCB5OUTDQDD7VY6H7544JIJJK3`](https://stellar.expert/explorer/testnet/contract/CCCLPU4PTBHWI62KX6KXVYUQCFPOBZWCB5OUTDQDD7VY6H7544JIJJK3) | `294e103f6350…` |
| tab | [`CDXP4POAVA2H2232Y5POK3GI2MJVK5O2H7D2MROOHBBZJYKCEXSO7CE5`](https://stellar.expert/explorer/testnet/contract/CDXP4POAVA2H2232Y5POK3GI2MJVK5O2H7D2MROOHBBZJYKCEXSO7CE5) | `b136f733bf75…` |
| USDC (USDC, Circle testnet) | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) | |
<!-- deployments:end -->

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        App["Try page and app<br/>React, Vite"] --> SDK["TypeScript SDK<br/>+ generated bindings"]
    end
    subgraph Stellar["Stellar testnet (Soroban)"]
        Cheque["Cheque contract<br/>no admin"]
        Pool["Cash now pool"]
        Tap["Test USDC tap"]
        Batch["Batch<br/>pay a team"]
        Batch -->|writes| Cheque
        Blend["Blend v2 pool"]
        Pool -->|buys and settles| Cheque
        Pool <-->|spare cash| Blend
    end
    subgraph Services["Services (one container)"]
        Guardian["Guardian agent"]
        House["House bot"]
        Admin["Demo admin<br/>rate limited"]
    end
    Anchor["SDF test anchor<br/>SEP-10, SEP-24"]
    SDK --> Cheque & Pool & Tap & Batch
    SDK --> Anchor
    App -.->|put on ice| Admin
    Admin --> Blend
    Guardian -->|park, unpark| Pool
    House --> Cheque & Pool
```

The services are optional. If they are down, cheques still settle, because anyone can call `settle`; only the Guardian agent's lending, the automatic settling, the house bot and the "put on ice" button stop.

| Part | Path | What it does |
|---|---|---|
| Cheque contract | [contracts/cheque](contracts/cheque) | Holds every open cheque's USDC. `write`, `transfer`, `settle`, `release` |
| Pool contract | [contracts/pool](contracts/pool) | Savers' shares, Cash now pricing, held cheques, parking spare cash |
| Batch contract | [contracts/batch](contracts/batch) | Writes a list of cheques in one call, within fixed limits. Holds no money, has no admin |
| Tap contract | [contracts/tap](contracts/tap) | Test USDC for each new try-page account, once per address, with a daily cap |
| Mock venue | [contracts/mock-venue](contracts/mock-venue) | A stand-in for Blend with a status tests can set. On testnet the pool uses a real Blend v2 pool |
| Acceptance tests | [tests/acceptance](tests/acceptance) | The spec's rules as tests, written before the contracts |
| SDK | [packages/sdk](packages/sdk) | Typed errors, pricing, quotes, recent cheques from events, the demo accounts |
| Bindings | [packages/bindings](packages/bindings) | Generated from the contracts' wasm; a check fails if they drift |
| Services | [packages/services](packages/services) | The Guardian agent, the keeper that settles due cheques, the house bot and the demo admin |
| App | [apps/try](apps/try) | The landing page, the try page and the app pages |
| End to end | [tests/e2e](tests/e2e) | The testnet runs listed under [Run the tests](#3-run-the-tests) |

## Build and run

You need Rust with the `wasm32v1-none` target, the Stellar CLI, Node 22, pnpm and [just](https://github.com/casey/just).

```bash
rustup target add wasm32v1-none
pnpm install
just build          # contracts, then the TypeScript bindings
just test           # contract, acceptance and TypeScript tests
just try            # the app on localhost, against the live testnet contracts
bash scripts/check.sh --fast
```

`check.sh --fast` runs on every push: formatting, clippy, every test, and checks that fail if the bindings, error lists, demo clock, env vars or generated tables fall out of step with the code. The nightly run adds mutation testing and the testnet end-to-end run.

<details>
<summary><b>Run the services, or deploy your own copy</b></summary>

Copy `.env.example` to `.env`, fill in the keys, and run `just services`.

`just deploy testnet` deploys or upgrades every contract and rewrites `deployments/testnet.json`. It is safe to rerun after a testnet reset. It keeps the recorded Blend pool while that is live; without one, set `VENUE_ID` to a Blend v2 pool, or it deploys the mock venue and labels it as a mock.

</details>

## Honest limitations

- **Testnet only, not audited.** Tests and mutation testing are not an audit. Mainnet would need one, and real keys behind the pool's admin and Guardian agent roles (today they are single testnet keys).
- **The Blend pool is our own deployment.** It runs Blend v2's published pool contract, unmodified (its wasm hash under [Deployments](#deployments) is `lendingPoolV2` in [Blend's own list](https://github.com/blend-capital/blend-utils/blob/main/testnet.contracts.json)), created through a pool factory and backstop we also deployed from Blend's published wasm. We run it ourselves because the demo has to put it on ice on demand, which only a pool's admin can do, and because activating a pool on Blend's official testnet deployment needs more test BLND than its faucet gives. Its backstop deposit is a test token we issued. Nobody borrows from it, so the parked cash earns no interest today.
- **The half limit applies when money is lent.** If savers withdraw afterwards, the lent share of what's left can rise above half. The agent takes the excess back on its next check; if the agent is down, it stays lent until Blend stops being active or a saver or cheque needs the cash.
- **The demo clock.** On testnet one day is 4 seconds, so a 30-day cheque settles in two minutes. Each contract takes the day length at deploy (86,400 on mainnet), and prices are identical at either value.
- **The bank is a test bank.** The last step runs a real SEP-24 withdrawal against SDF's test anchor, which takes at most 10 USDC at a time and pays no real bank. A live product would need an agreement with a licensed anchor.
- **The keeper is a convenience.** It settles every cheque about a minute after its due date, so visitors still get to press **Settle cheque** themselves. It holds no special right: `settle` is open to anyone and always pays the holder.
- **The tap is restocked by hand.** New accounts get test USDC from our tap, which we refill from testnet liquidity.
- **One borrower.** Blend's lending on Stellar today is concentrated: on 20 Dec 2026 one account owed 95% of all Blend debt ([our numbers](docs/research/blend-2026-12-20.md)). That is why the pool lends only spare cash, refuses loans that would pass half its value, and leaves as soon as a venue stops being active.

## Licence

[MIT](LICENSE)
