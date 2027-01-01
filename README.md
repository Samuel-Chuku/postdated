<p align="center">
  <a href="https://postdated-cyan.vercel.app/try"><img src="docs/images/banner.jpg" alt="Postdated: cheques that can't bounce. A 2,000 USDC cheque to Ada, locked on Stellar testnet." width="100%"></a>
</p>

<p align="center">
  <a href="https://github.com/Samuel-Chuku/postdated/actions/workflows/check.yml"><img src="https://github.com/Samuel-Chuku/postdated/actions/workflows/check.yml/badge.svg?branch=main" alt="check workflow status"></a>
  <img src="https://img.shields.io/badge/Stellar-testnet-0E4A3A" alt="Stellar testnet">
  <img src="https://img.shields.io/badge/contracts-Soroban-0E4A3A" alt="Soroban contracts">
  <img src="https://img.shields.io/badge/money-test%20USDC%20only-F2A65A" alt="Test USDC only">
</p>

<h3 align="center"><a href="https://youtu.be/daCXVkVRImk">Watch the film</a> · <a href="https://postdated-cyan.vercel.app/try">Try it in your browser</a> · <a href="ROADMAP.md">Roadmap</a></h3>
<p align="center">To try it you need no wallet and no sign-up. It takes about five minutes.</p>

# Postdated

**A cheque that can't bounce, and that you can cash today for pennies.**

A freelancer finishes December's work on the 1st and is told the invoice will be paid on the 30th. Two things can go wrong: the client never pays, and rent is due on the 15th.

**Postdated fixes both.** The payer locks USDC on Stellar when they write the cheque, so the money is provably there and they can't take it back. The receiver waits for the date, or taps **Cash now** and is paid in seconds at about 7% a year. Savers fund those early payouts and earn the discount.

**It isn't only an escrow.** An escrow holds money until a date; here the locked money is useful from day one. And an autonomous [Guardian agent](#the-guardian-agent) looks after the savers' spare cash: it lends it on Blend, checks Blend every few seconds, and pulls it back when Blend stops being active. The contracts limit what it can do, so even a stolen agent key can't touch a cheque.

**Your own AI agent can use it too.** Give Claude, or any assistant that speaks MCP, [an allowance](#your-ai-agent): it writes cheques for you inside limits a contract holds, and asks your wallet before it goes further. For requests that cost a cent, it [opens a tab](#tabs-for-payments-too-small-for-a-cheque). [Connecting one](#let-your-agent-write-cheques-and-open-tabs) takes three steps.

It can be that cheap because the money is already locked. Whoever buys the cheque early isn't betting on the client paying, only waiting for a date.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/cost-dark.png">
  <img src="docs/images/cost.png" alt="Bar chart of what it costs to be paid early, as a simple yearly rate: employer wage advance about 110%, invoice factoring about 38%, Fiverr Early Payout about 26%, Postdated Cash now 7%." width="100%">
</picture>

<sub>Sources: wage advance, <a href="https://www.consumerfinance.gov/data-research/research-reports/data-spotlight-developments-in-the-paycheck-advance-market/">CFPB</a> · factoring, <a href="https://www.nerdwallet.com/business/loans/learn/invoice-factoring">NerdWallet</a> · Fiverr, <a href="https://www.lilachbullock.com/how-much-does-fiverr-take-fees-and-payouts/">Lilach Bullock</a> · Cash now, <a href="spec/postdated.md#pricing">the pricing in our spec</a></sub>

> Testnet only. Test money only. The contracts are not audited.

**Contents:** [Test it](#test-it) · [How it works](#how-it-works) · [The Guardian agent](#the-guardian-agent) · [Your AI agent](#your-ai-agent) · [What can't happen](#what-cant-happen) · [The app](#the-app) · [Use it in your app](#use-it-in-your-app) · [Proofs](#proofs) · [Deployments](#deployments) · [Architecture](#architecture) · [Build and run](#build-and-run) · [Limitations](#honest-limitations)

## Test it

| | Where | Time | You need |
|---|---|---|---|
| **1** | [On the site](#1-on-the-site): play all three sides of a cheque | about 5 min | a browser |
| **2** | [Ask the live contracts](#2-ask-the-live-contracts): try to cancel someone's cheque | 1 min | the Stellar CLI |
| **3** | [Run the tests](#3-run-the-tests): contracts, then the whole story on testnet | 2 to 5 min | Rust, Node and pnpm |
| **4** | [Give your AI agent an allowance](#4-give-your-ai-agent-an-allowance): let it pay, and approve when it asks for more | about 5 min | a wallet, Node, pnpm and an MCP client such as Claude Code |

### 1. On the site

### **[postdated-cyan.vercel.app/try](https://postdated-cyan.vercel.app/try)**

The page makes three throwaway testnet accounts in your tab (their keys never leave it) and gives them test money. Each step that moves money is a real testnet transaction you can open.

| Step | What you do | What to look for |
|---|---|---|
| 1 | **Set up three accounts** | Northwind Studio pays, Ada is a freelancer, a saver funds Cash now |
| 2 | **Northwind writes a cheque** | 2,000 USDC leaves Northwind and is locked, due in 30 days. Pick **Several people** to write three at once |
| 3 | **Ada cashes it now** | The quote, then the money in her account in seconds |
| 4 | **Northwind tries to cancel** | **Refused.** Northwind isn't the holder. The failed transaction is on testnet, and linked |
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
    <td><img src="docs/images/step-ice.png" alt="Step 8, the safety drill: Blend is on ice, 23,198.00 USDC was brought back to the pool, and putting more in is refused by the contract, error 8, VenueNotActive."><br><b>Step 8.</b> The drill: Blend goes on ice, the cash comes home, and the pool refuses to lend more</td>
    <td><img src="docs/images/step-bank.png" alt="Step 9: signed in to the anchor, form filled in, 10.00 USDC sent, completed with 9.00 paid out after the fee."><br><b>Step 9.</b> From a cheque to a (test) bank</td>
  </tr>
</table>

**Try to break it.** After writing to several people, open any cheque in the list and press its tests: take it back as the payer, cash it as someone else, settle it early, or pay it twice. The contract refuses each one, and every refusal is a failed transaction you can open.

**Or use your own wallet.** Press **Connect wallet** on the Cheques, Pool, Write or Agent page, with [Varial](https://varialwallet.com/) (formerly Freighter) set to Testnet. **Set up wallet** gets you test XLM and test USDC, then you can write, cash and save as yourself. You approve every transaction in the wallet, and your key never leaves it.

### 2. Ask the live contracts

No key and no clone: these only simulate a call, so nothing is signed or sent. You need the [Stellar CLI](https://developers.stellar.org/docs/tools/cli).

**Read a cheque.** Number 665 is the one in [our film](https://youtu.be/daCXVkVRImk). Its `status` is 1, which means paid:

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

**Read the most an AI agent can ever be allowed.** These caps are compiled into the allowance contract, so no owner, and nobody at Postdated, can raise them: 10,000 USDC a cheque and 50,000 in any 24 hours, in the same units.

```bash
stellar contract invoke --network testnet --send=no \
  --source-account GDKQJXJXCNOULKKSTSNCSRKZIB65LQU3YF7PWSALJF4SC2JJTC6YCTXC \
  --id CCCLPU4PTBHWI62KX6KXVYUQCFPOBZWCB5OUTDQDD7VY6H7544JIJJK3 \
  -- limits
```

### 3. Run the tests

```bash
git clone https://github.com/Samuel-Chuku/postdated.git
cd postdated
cargo test -p postdated-acceptance
```

That runs the spec's rules, written as tests before the contracts were. It needs only [Rust](https://rustup.rs). To go further:

**On your computer**

| Run this | What it checks | Needs |
|---|---|---|
| `cargo test --workspace` | All 292 contract tests, including attacks on each function | Rust |
| `pnpm install`, then `pnpm -r test` | The SDK, services, app and agent tools, including the spec's price example, which the contract is tested against too | Node 22, pnpm |

**On testnet, with fresh accounts.** After `pnpm install`, each of these is `pnpm --filter @postdated/e2e` and the name:

| Name | What it checks |
|---|---|
| `test:testnet` | A whole cheque: write, refused cancel, cash now, settle, withdraw |
| `example` | The [SDK example](#use-it-in-your-app): a cheque written, a refused cancel, cash now |
| `test:team` | One signature writes 20 cheques, and the contract refuses 21 |
| `test:refusals` | Every move the contracts must refuse, sent for real, so each lands as a failed transaction with the right error |
| `test:allowance` | An owner gives an agent a budget. It pays, is refused past each limit, asks for more, and the owner approves or declines |
| `test:mcp` | Two agents do a whole deal using only the [agent tools](#the-tools-it-gets): ask, pay, check, cash |
| `test:tab` | An agent pays a web service 200 times from one [tab](#tabs-for-payments-too-small-for-a-cheque), and the service collects once. Forged, repeated and oversized payments are refused |
| `test:slow-wallet` | A slow signature still goes through while other people write cheques |
| `test:anchor` | Cash now, then a bank withdrawal through SDF's test anchor |

**On the live site, in a real browser.** These need Chrome. Put `TRY_URL=https://postdated-cyan.vercel.app` in front:

| Name | What it checks |
|---|---|
| `test:request` | Two browsers: a freelancer sends a request link, the client pays it, the freelancer cashes the cheque |
| `test:team-page` | A visitor pastes a list and pays everyone on it |
| `test:try-team` | The guided story with three cheques, every test button, and a visitor who reads slowly. About 6 minutes |
| `test:wallet` | The app with a visitor's own wallet: write, cash, settle, deposit, withdraw. A stand-in signs for the extension |
| `test:agent-page` | A wallet sets an agent's limits, approves and declines its requests, changes the limits and stops it |
| `test:tab-page` | One agent buys from another by tab. The owner watches on the page, approves a second tab, ends the first and gets the rest back |

For example, `TRY_URL=https://postdated-cyan.vercel.app pnpm --filter @postdated/e2e test:agent-page`. To time the Guardian agent's exit from our Blend pool, run `SERVICES_URL=https://api-postdated.hirving.dev just demo-guardian` (needs [just](https://github.com/casey/just)).

None of these needs a key or an `.env` file. Everything after the first table uses the public testnet, so a slow answer from it can fail a run; run it again. [Proofs](#proofs) lists the command for each single claim.

### 4. Give your AI agent an allowance

You need a Stellar wallet set to Testnet, [Node 22](https://nodejs.org), [pnpm](https://pnpm.io/installation) and an MCP client. These steps use [Claude Code](https://docs.anthropic.com/en/docs/claude-code).

**Make the agent's key.** From the folder you cloned:

```bash
pnpm install
pnpm --filter @postdated/mcp agent:connect
```

It prints a link and waits. Open the link in the browser that has your wallet, choose the limits and press **Allow this agent**. If the wallet is new, **Set up wallet** on that page gets it test XLM and test USDC. The command finds your approval on chain by itself. The agent's key stays on your computer and yours stays in your wallet.

**Give Claude Code the tools**, then start a new session:

```bash
claude mcp add postdated -- node "$PWD/packages/mcp/dist/main.mjs"
```

| Ask it | What to look for |
|---|---|
| "What's in my Postdated account?" | Your limits, as the contract holds them |
| "Write a 20 USDC cheque to *a testnet account*, due in 30 days" | It pays at once: one cheque an hour needs nobody |
| "Now write another for 15" | **It can't.** It sends you a request and a link, and nothing is written |
| Open the link and press **Approve request** | One signature in your wallet, and the cheque is written |
| "Write one for 5,000" | **Refused** by your limit, before it reaches you |
| "Open a tab of 1 USDC for *a testnet account*" | Another request for you. Once it's approved, the tab is on the agent's page with an **End tab** button |
| Press **Stop agent** on the page | What's left comes back to your wallet, with its transaction |

Would your assistant rather do the setup? Press **Agent** on [the agent page](https://postdated-cyan.vercel.app/agent) and paste what it copies. **CLI** copies the commands above.

To watch two agents trade by tab, one selling and one buying, follow [the guide](packages/mcp#cheques-for-jobs-tabs-for-tiny-requests).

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
- **Fees are under a cent.** In [our recorded run](docs/demo-trace.json), writing a cheque cost 0.017 XLM and cashing it early 0.061, both less than a cent at $0.11 an XLM (1 January 2027). That makes Cash now worth doing on a 25 USDC invoice. A cheque an AI agent writes goes through its allowance, and cost about 2 cents.
- **Anchors reach bank accounts** through SEP-24, so a freelancer paid by cheque can end up with money in the bank.
- **Blend** gives the pool somewhere to lend idle cash, with a status the pool can read on chain before trusting it.
- **A contract can have no owner.** The cheque contract has no admin key and can't be upgraded, so "nobody can take your cheque" is something you can check in its code. The pool, which holds savers' money and not cheques, does have an admin.
- **Companies already pay many people at once here**, with SDF's open-source [Stellar Disbursement Platform](https://developers.stellar.org/docs/platforms/stellar-disbursement-platform). It is a natural place to write a month's cheques from. Postdated already writes 20 cheques with one signature, but isn't connected to it yet.

### How Postdated earns

The protocol takes **10% of each discount**, when a cheque is cashed early. On 2,000 USDC cashed 30 days ahead, the discount is 11.44: savers keep 10.30 and Postdated earns 1.14. Writing a cheque, waiting for its date and settling it carry no Postdated fee. There is no token.

## The Guardian agent

<p align="center">
  <img src="docs/images/agent.png" alt="The Guardian agent during a real drill on the pool page. Its heartbeat shows one blip per check. Blend is on ice with 0.00 USDC lent, all 46,050.74 USDC of the pool's cash is back in the pool 5 seconds later, and a timer shows when Blend becomes active again." width="80%">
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

## Your AI agent

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/yours-dark.png">
  <img src="docs/images/yours.png" alt="How an allowance works. 1: you put USDC in the allowance contract from your wallet and set the limits. 2: your AI agent pays by writing one cheque an hour. 3: for a second one within the hour, or a list, it asks, and the request waits for you. 4: you approve or decline in your wallet. The allowance contract writes each cheque into the cheque contract." width="100%">
</picture>

The Guardian agent is ours and follows fixed rules. This one is yours: Claude, or any assistant that speaks [MCP](https://modelcontextprotocol.io). It can hire, pay and get paid by cheque, and it never holds your money or your key.

1. **You set the limits.** Put USDC in the allowance contract and choose the most for one cheque, the most in any 24 hours, and how many days it runs.
2. **It pays on its own, slowly.** One cheque or [tab](#tabs-for-payments-too-small-for-a-cheque) an hour, inside those limits.
3. **For anything more, it asks.** A second one within the hour, a list of up to 20, or more to one person than a single cheque allows becomes a request. Asking moves no money.
4. **You answer in your wallet.** You see every account, amount and memo. One signature writes the whole list, or none of it.
5. **You can stop it at any time.** What's left comes back to you in the same transaction, and its past activity stays on its page.

<img src="docs/images/approval.jpg" alt="Two screens of the agent page. Left: the agent asks for approval of three cheques, 120.00 USDC in all, with full account ids, and a warning that one account gets 105.00 from the list while the limit for one cheque is 100.00. Right: approved and written, with the three cheque numbers, 820.00 USDC left, and the start of the agent's activity." width="100%">

<sub>Allowance 18 on testnet, from one run on the live site.</sub>

Look at the warning on the left: one payment had been cut in two to fit under the limit, and the page said so before the owner signed.

### Let your agent write cheques and open tabs

**1. Connect it.** Pick one:

- **Your assistant does it.** Press **Agent** on [the agent page](https://postdated-cyan.vercel.app/agent), paste what it copies into your assistant, and it runs the steps and sends you a link.
- **You do it.** From the folder you cloned, with [Node 22](https://nodejs.org) and [pnpm](https://pnpm.io/installation):

```bash
pnpm install
pnpm --filter @postdated/mcp agent:connect
claude mcp add --scope user postdated -- node "$PWD/packages/mcp/dist/main.mjs"
```

The second command makes the agent's key, prints a link and waits for step 2. The third is for Claude Code, and `--scope user` gives it the tools in every folder. In another assistant, add `node <your folder>/packages/mcp/dist/main.mjs` as a stdio MCP server.

**2. Set its limits.** Open the link in the browser that has your wallet, choose the limits and press **Allow this agent**.

**3. Start a new session and ask in your own words.** The assistant picks the tool:

| You want | Say | What happens |
|---|---|---|
| To pay one person | "Write G… a cheque for 40 USDC, due in 30 days, for the logo" | Written at once if it's the first payment within the hour. If not, it sends you a request to approve |
| To pay a team | "Pay these three people by cheque: …" | One request. You sign once and every cheque is written |
| To buy many small things | "Open a tab of 5 USDC for G… and pay 0.01 for each question" | One payment inside your limits, then each question is paid with a signature and no fee |
| To get paid | "Make a link asking for 25 USDC, and check the cheque is locked before you start" | You get a link to send to whoever pays. The assistant then checks on chain that the money is there |
| To sell for a cent a time | "You charge 0.01 USDC an answer. Take a tab payment before each one" | It checks each payment first and collects the total in one transaction |

Building your own agent in code? It can do the same with the SDK: [an allowance and tabs in a few lines](#use-it-in-your-app).

### Tabs, for payments too small for a cheque

An agent that buys a fact, a price or a translation may pay 0.01 USDC at a time, hundreds of times. A cheque for each would cost more in fees than it pays. So it opens a tab with that one service:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/tabs-dark.png">
  <img src="docs/images/tabs.png" alt="How a tab works, in three rows. 1, open: your AI agent sets 5.00 USDC aside in the tab contract for one service. 2, use: each request goes straight to the service with a newly signed total, 0.01, 0.02, 0.03 up to 2.00, with no transaction and no fee. 3, close: the service sends the last total, the contract pays it 2.00 and the other 3.00 comes back to the allowance." width="100%">
</picture>

1. **Open.** The agent locks an amount for the service, say 5 USDC, in one transaction.
2. **Use.** With each request it signs the new total: 0.01, 0.02, 0.03. There is no transaction and no fee. The service checks the signature, then answers.
3. **Close.** The service sends only the last total. The contract pays it that much and returns the rest to the allowance.

<img src="docs/images/tab.jpg" alt="Two screens of the agent page. Left: tab 10 is open for one service, for price lookups, with 5.00 USDC set aside, 0.10 collected and an End tab button. Right: tab 10 ended, 4.50 USDC came back, and the activity lists what each tab paid and returned." width="100%">

<sub>Tabs 10 and 11 on testnet, from one run of `test:tab-page`.</sub>

In our test an agent paid a web service 200 times, about 5 ms each with signing and checking, and the service collected all 2 USDC in [one transaction](https://stellar.expert/explorer/testnet/tx/40dddf3a88d2be69b6d3cc1ab125e5ddbd5c1e5b2a21ef8e812ec27608e8096d).

| | A cheque | A tab |
|---|---|---|
| **Good for** | One job, one price | Many tiny payments to one service |
| **Transactions** | One to write, one to pay | One to open, one to collect, however many payments |
| **Paid** | On its date, or early with Cash now | Whenever the service collects |
| **What isn't earned** | The full amount is always paid | Comes back |
| **In your limits** | Its amount | The whole tab, even if most of it comes back |

**No one signs or pastes anything by hand.** The payment is one line of text that the agent's program sends along with each request, like a ticket in a header. You approve at most once, when a tab opens.

**You can end a tab from the page.** Press **End tab** and sign. The agent can't pay from it any more, and the service has 120 seconds to collect what it already earned. Then press **Bring … USDC back** and sign, and the rest returns to the allowance. If the service closes the tab itself, the rest returns without you.

### What holds the limits

**The contract does, not the assistant's good manners.** An AI can be talked into things, and a key can be copied. So the rules sit where neither matters:

| If this happens | What the contract does |
|---|---|
| A web page or memo convinces the agent to pay a stranger | One cheque or tab an hour, up to your limit. The next one waits for your signature |
| It cuts a large payment into small ones | One person can get at most one cheque's limit in 24 hours without you |
| It swaps the list while you're reading it | Your signature names one request and its total. The new list doesn't fit it |
| Someone copies its key and skips our tools | The same limits apply. The key can't withdraw, raise a limit or reopen an allowance |
| You approve something over a limit | It's still refused. Only a new allowance, signed by you, raises one |
| A service wants more than it earned | It can collect only a total the agent signed, never more than the tab holds, and the same total pays once |
| You do nothing | A request expires after 7 days, and the allowance on its end date |

The most any owner can set is compiled in: 10,000 USDC a cheque, 50,000 in any 24 hours, 20 cheques and tabs a day, 5 tabs open at once, 90 days. Neither the allowance contract nor the tab contract has an admin, a pause or an upgrade.

### The tools it gets

| Tool | What it does | Moves money |
|---|---|---|
| `my_account` | Its address, its USDC, and what you still allow | No |
| `check_cheque` | Is the money locked, for whom, until when. An agent checks this before it starts work | No |
| `my_cheques` | Cheques made out to it in about the last day | No |
| `request_payment` | A link that asks someone to pay it | No |
| `write_cheque` | Pays one person, or asks you when it isn't the first within the hour | Yes |
| `write_cheques` | Asks you to approve 2 to 20 cheques at once | Once you approve |
| `check_request` | Whether you approved or declined | No |
| `cash_cheque` | Collects a cheque on its date, or slightly less before it | Yes |
| `open_tab` | Locks an amount for one service, or asks you when it isn't the first payment within the hour | Yes |
| `pay_from_tab` | Signs one payment from a tab, with no transaction and no fee | Signs for it |
| `take_tab_payment` | For an agent that sells: checks a payment before doing the work | No |
| `my_tabs` | The tabs it pays from, and the tabs that pay it | No |
| `end_tab` | Collects what it earned, or starts getting the rest of its own tab back | Yes |

There is no tool to raise a limit, approve a request or withdraw, because the agent's key can't.

<details>
<summary><b>More than one agent, or no browser wallet</b></summary>

Name each agent, and it gets its own key, money, limits and page:

```bash
pnpm --filter @postdated/mcp agent:connect --name research
```

Without a browser wallet, the terminal can hold the owner's key too. These run from the repo with `pnpm --filter @postdated/mcp`:

| Command | What it does |
|---|---|
| `agent:open` | Makes an owner key, asks for your limits and opens the allowance |
| `agent:limits` | Changes the limits |
| `agent:requests` | Shows what the agent asks for, and approves or declines it |
| `agent:close` | Stops the agent and returns what's left |

The full guide is in [packages/mcp](packages/mcp).

</details>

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
| **An AI agent can't outspend its owner** | The allowance contract holds the limits, and its key can only write cheques, open tabs and ask. Past one an hour, nothing is written without the owner's signature |
| **A service can't take more than it earned** | The tab contract pays only a total the agent signed, for that one tab. What the service already collected is never paid twice |
| **An approval can't be swapped** | The owner signs for one request and its total, and every limit is checked again on the yes |
| **The pool can't grow too big to use** | Settling is capped per call and valuation uses running sums, so there are no unbounded loops |

## The app

<img src="docs/images/pages.jpg" alt="The pool page with its cash, cheques by due date and the Guardian agent's live card; the list of recent cheques on testnet; and the try page on a phone." width="100%">

| Page | What it shows |
|---|---|
| [`/`](https://postdated-cyan.vercel.app/) | A live cheque from testnet and a quote you can play with |
| [`/try`](https://postdated-cyan.vercel.app/try) | The guided story in nine steps, paying one person or several |
| [`/cheques`](https://postdated-cyan.vercel.app/cheques) | Recent cheques, your own, your request links and the latest payments. Each cheque has a permanent page with its transactions and what its holder can do |
| [`/pool`](https://postdated-cyan.vercel.app/pool) | The pool's cash, its cheques by due date, where spare cash sits, and a saver's deposit and withdraw |
| [`/write`](https://postdated-cyan.vercel.app/write) | Write a cheque to Ada, or to any Stellar account that can hold USDC. Pick [Several people](https://postdated-cyan.vercel.app/write?pay=many) to pay up to 20 with one signature |
| [`/request`](https://postdated-cyan.vercel.app/request) | Ask to be paid: make a link that opens a filled-in cheque for your client to sign, then watch it arrive |
| [`/agent`](https://postdated-cyan.vercel.app/agent) | Let an AI agent pay for you: its limits, its open tabs, what it asks you to approve, and everything it did. Each agent, past ones too, has its own page |
| [`/proofs`](https://postdated-cyan.vercel.app/proofs) | Every claim below, with its command and evidence |

**Ask to be paid.** Ada makes a link, her client opens a cheque already filled in, and it appears on her page once it's written:

<img src="docs/images/request.jpg" alt="Three screens. Ada asks for 250 USDC and copies a link; her client's phone opens the same request, ready to write; Ada's page shows cheque 2043, locked for her." width="100%">

<sub>Cheque 2043 on testnet, from one run on the live site.</sub>

Links she sent are kept under Cheques, so she can close the page and come back.

**Pay a team.** On the Write page, pick Several people and paste a list from a spreadsheet. Each line has its own amount and date. Sign once, and each person chooses for themselves: wait for the date, or cash now.

<img src="docs/images/team.jpg" alt="Two screens. A pasted list of three payments of 250, 350 and 450.50 USDC, ready to write; then the three cheques, each with its own number, and one of them shown locked." width="100%">

<sub>Cheques 2039 to 2041 on testnet, written in one transaction.</sub>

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

To let a program pay within limits, give its key an allowance. `owner` and `agent` are signers too:

```ts
// 600 USDC for this agent: at most 100 a cheque and 250 in any 24 hours, for 7 days.
const expires = BigInt((await pd.chainTime()) + 7 * 86_400);
const { value: id } = await pd.openAllowance(owner, {
  agent: agent.publicKey(),
  amount: usdc("600"),
  perCheque: usdc("100"),
  perDay: usdc("250"),
  expires,
});

// The agent pays by itself, once an hour.
const in30 = await pd.dueIn(30);
await pd.writeAsAgent(agent, id, { to, amount: usdc("80"), due: in30, memo: "Research" });

// For more, it asks, and the owner signs for exactly that list.
const term = BigInt(30 * pd.net.daySeconds);
await pd.requestAsAgent(agent, id, [
  { to, amount: usdc("60"), term, memo: "Design" },
  { to, amount: usdc("40"), term, memo: "Copy" },
]);
const request = (await pd.lastRequests([id])).get(id)!;
await pd.approveRequest(owner, id, request);
```

To sell something for a cent a request, take payments from a tab. This is the whole check in a web service, where `service` is its signer:

```ts
let earned = 0n;
const pay = readTabPayment(request.headers["x-tab-payment"])!;
const tab = await pd.getTab(pay.tab); // who it pays, how much it holds, and whether it's closing
earned += checkTabPayment(pd.net, tab, pay, { me: service.publicKey(), had: earned, price: usdc("0.01") }); // throws if it isn't paid

// Later, one transaction for all of it. The rest goes back.
await pd.endTab(service, pay.tab, pay);
```

The buyer's side is `tabPaymentText(signTab(pd.net, agent, tab, total))`, where `total` is everything it has paid so far. Both sides run in [test:tab](tests/e2e/src/tab.ts).

The [whole example](tests/e2e/src/pay-by-cheque.ts) runs on testnet with fresh accounts: `pnpm --filter @postdated/e2e example`. The allowance calls are used the same way in [test:allowance](tests/e2e/src/allowance.ts). The SDK isn't on npm yet, so use it from this repo.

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
| An AI agent writes one cheque an hour within its owner's limits. Past that, nothing is written until the owner signs, and then the whole list is | `pnpm --filter @postdated/e2e test:allowance` | [tx 4159d128…](https://stellar.expert/explorer/testnet/tx/4159d128dccc20388ba9d4b4b9b53b2af826c54d64821435b8d7b66748c509c0) |
| Two agents, played by a script, did a whole deal with only the tools we give an AI assistant: ask, pay, check the money is locked, cash early | `pnpm --filter @postdated/e2e test:mcp` | [tx 83e75802…](https://stellar.expert/explorer/testnet/tx/83e75802b6704512efeb118a7c37abeebbc839e9f8575480828ad9e4dde1abac) |
| An agent paid a web service 200 times, 0.01 USDC each, from one tab. The payments took no transaction, and the service collected them all in one | `pnpm --filter @postdated/e2e test:tab` | [tx 40dddf3a…](https://stellar.expert/explorer/testnet/tx/40dddf3a88d2be69b6d3cc1ab125e5ddbd5c1e5b2a21ef8e812ec27608e8096d) |
| 292 contract tests: what must work, and what must be refused | `cargo test --workspace -- --list \| grep -c ': test'` | [contracts](contracts) |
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
    subgraph Computer["The owner's computer"]
        AI["AI assistant<br/>Claude or any MCP client"] --> MCP["Agent tools<br/>MCP server"]
    end
    subgraph Stellar["Stellar testnet (Soroban)"]
        Cheque["Cheque contract<br/>no admin"]
        Pool["Cash now pool"]
        Tap["Test USDC tap"]
        Batch["Batch<br/>pay a team"]
        Batch -->|writes| Cheque
        Allowance["Allowance<br/>an agent's limits"]
        Allowance -->|writes| Cheque
        Tab["Tab<br/>many tiny payments"]
        Allowance -->|opens| Tab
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
    SDK -->|owner signs| Allowance
    MCP -->|agent signs| Allowance
    MCP -->|cash a cheque| Pool
    MCP -->|collect| Tab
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
| Allowance contract | [contracts/allowance](contracts/allowance) | An agent's budget and limits, its requests and the owner's answers. Writes cheques and opens tabs, has no admin |
| Tab contract | [contracts/tab](contracts/tab) | Holds what an agent set aside for one service, pays it the last total the agent signed and returns the rest. Has no admin |
| Tap contract | [contracts/tap](contracts/tap) | Test USDC for each new try-page account, once per address, with a daily cap |
| Mock venue | [contracts/mock-venue](contracts/mock-venue) | A stand-in for Blend with a status tests can set. On testnet the pool uses a real Blend v2 pool |
| Acceptance tests | [tests/acceptance](tests/acceptance) | The spec's rules as tests, written before the contracts |
| SDK | [packages/sdk](packages/sdk) | Typed errors, pricing, quotes, cheques, team payments, tabs, allowances and their history from events, the demo accounts |
| Bindings | [packages/bindings](packages/bindings) | Generated from the contracts' wasm; a check fails if they drift |
| Agent tools | [packages/mcp](packages/mcp) | The MCP server an AI assistant uses, and the `agent:` commands for its owner |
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
- **An allowance limits an agent; it doesn't make it wise.** A fooled agent can still write one cheque an hour to the wrong person, and a cheque can't be cancelled. Set limits you could lose. With `agent:connect` only the agent's key is on your computer; `agent:open` keeps the owner's there too, in a file an assistant might read, so keep that one to testnet.
- **A service has to be there to collect.** If you end a tab first, the service has 120 seconds on testnet (we plan a day for mainnet) to send its last total. If it's away for all of it, it loses what it hadn't collected. Our agent tools collect by themselves, but only while they run.
- **Opening a tab isn't free.** Each one we opened cost the agent 0.44 to 0.47 XLM in network fees, about 5 cents, mostly to keep its record on chain for months, and collecting about 0.001. So a tab pays off over many requests, not two.
- **A tab is a known idea**, a one-way payment channel. What is ours is putting it inside an owner's limits and approvals.
- **An agent's activity goes back 7 days**, because that is as long as testnet's public servers keep events. Its cheques stay on chain, each with its own page.
- **The tap is restocked by hand.** New accounts get test USDC from our tap, which we refill from testnet liquidity.
- **One borrower.** Blend's lending on Stellar today is concentrated: on 20 Dec 2026 one account owed 95% of all Blend debt ([our numbers](docs/research/blend-2026-12-20.md)). That is why the pool lends only spare cash, refuses loans that would pass half its value, and leaves as soon as a venue stops being active.

## Licence

[MIT](LICENSE)
