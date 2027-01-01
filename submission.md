![Postdated: a 2,000 USDC cheque to Ada, locked on Stellar testnet](docs/images/banner.jpg)

# Cheques that can't bounce, cashable today.

Your client locks the USDC on Stellar when they write it, and you wait for the date or cash it now for about 7% a year.

---

Every invoice is a postdated cheque: the work is done, the money is promised, and the person who did the work waits 30, 60 or 90 days for it. **Postdated puts that promise on Stellar.** The client locks the USDC the moment they write the cheque, so it can't bounce and can't be cancelled, and the receiver either waits for the date or cashes it in seconds for about 7% a year. Savers fund those early payouts and earn the discount.

Getting paid early costs freelancers and small suppliers between 26% and 110% a year today, because whoever pays early is betting on the client ([Lilach Bullock on Fiverr](https://www.lilachbullock.com/how-much-does-fiverr-take-fees-and-payouts/), [NerdWallet](https://www.nerdwallet.com/article/small-business/invoice-factoring), [CFPB](https://www.consumerfinance.gov/data-research/research-reports/data-spotlight-developments-in-the-paycheck-advance-market/)). A Postdated cheque is funded before anyone buys it, so the only thing left to wait for is the date.

![Yearly cost of being paid early: wage advance about 110%, factoring about 38%, Fiverr about 26%, Postdated 7%](docs/images/cost.png)

The habit is huge. 85% of freelancers are paid late at least some of the time ([Remote](https://remote.com/en-au/blog/reversing-late-payment-culture)), US workers took $32 billion in wage advances in 2022 ([CRS](https://www.everycrsreport.com/reports/IF12727.html)), and Brazilian merchants advanced R$614.9 billion of card receivables in 2025 ([Estado de Minas](https://www.em.com.br/colunistas/educando-seu-bolso/2026/05/amp/7431443-antecipacao-de-recebiveis-cresce-43-o-que-isso-revela-sobre-os-pequenos-negocios.html)). Postdated is that market without the credit check.

## Check it yourself in five minutes

| What | Where | Time |
| --- | --- | --- |
| Watch the film | [youtu.be/daCXVkVRImk](https://youtu.be/daCXVkVRImk) | 4 min |
| Play all three sides of a cheque, no wallet | [postdated-cyan.vercel.app/try](https://postdated-cyan.vercel.app/try) | 5 min |
| Follow the film's cheque, number 665: written, cashed early, paid | [written](https://stellar.expert/explorer/testnet/tx/8bbd268daf80401ca7d860798a9a6c4caea6d1b516cb2973e4ee708156309c26) · [cashed](https://stellar.expert/explorer/testnet/tx/2f7be0fcfc74ab556691116ee0c7f1c7d7e26483f3acdf8e4d470c6652404b98) · [paid](https://stellar.expert/explorer/testnet/tx/1d3c3eae980c1b73315599f5e6048f4a12b90aac0bedbab1cacac095c059d113) | 1 min |
| Watch the Guardian agent bring savers' cash home in a drill | [the transaction](https://stellar.expert/explorer/testnet/tx/9d9890a45af984db4806547b11926831e301926d3d93478db228da037aff7948) | 1 min |
| Try to cancel someone's cheque from your terminal | the command under "Built like a protocol" | 1 min |
| Ask a client to pay you with a link | [postdated-cyan.vercel.app/request](https://postdated-cyan.vercel.app/request) | 2 min |
| Pay a whole team with one signature | [postdated-cyan.vercel.app/write?pay=many](https://postdated-cyan.vercel.app/write?pay=many) | 2 min |
| Give your AI agent an allowance, and approve what it asks for | [postdated-cyan.vercel.app/agent](https://postdated-cyan.vercel.app/agent) | 5 min |
| See 200 payments of 0.01 USDC collected in one transaction | [the transaction](https://stellar.expert/explorer/testnet/tx/40dddf3a88d2be69b6d3cc1ab125e5ddbd5c1e5b2a21ef8e812ec27608e8096d) | 1 min |
| Read the code and run the tests | [github.com/Samuel-Chuku/postdated](https://github.com/Samuel-Chuku/postdated) | 2 min |

## How it works

![How the money moves between the payer, the cheque contract, the pool, savers and Blend](docs/images/flow.png)

| Who | What they do | What they get |
| --- | --- | --- |
| Payer | Locks USDC in a cheque, dated for when it's due | Proof they're good for it, without paying early |
| Receiver | Waits, or taps Cash now | Money today, at about 7% a year |
| Savers | Fund the pool that buys cheques | 90% of every discount, backed by money already locked |
| Guardian agent | Lends the pool's spare cash on Blend and brings it home when Blend is in trouble | Nothing: the contract gives it no way to pay itself |

A 2,000 USDC cheque due in 30 days cashes for 1,988.56 today. On day 30 anyone can settle it, and the contract pays whoever holds it.

## Why it has to be Stellar

- **USDC is native and cheap to move.** Transfers settle in seconds for less than a cent, so a 50 dollar cheque is still worth writing and cashing.
- **Soroban lets the cheque have no owner.** The cheque contract has no admin, no pause and no upgrade, and it is small enough to audit line by line.
- **Blend gives idle cash a job.** The pool can lend its spare cash between cheques, and Blend's pool status gives the agent a clear, on-chain signal to leave.
- **Anchors finish the job.** Stellar's SEP-24 anchors turn Cash now into a bank deposit. We ran it end to end with SDF's test anchor ([tx](https://stellar.expert/explorer/testnet/tx/cacb89047a7cb58dc2c52c5671e531205f001ebf00a06b6e26b247b9a16e77c4)).
- **Payroll already runs here.** The open-source [Stellar Disbursement Platform](https://stellar.org/sdp) pays contractors and aid recipients in USDC. Postdated payouts would be a natural addition.

## Try to break it

![The contract refuses the payer's attempt to cancel: error 5, NotHolder](docs/images/step-refused.png)

| Attempt | What the contract says |
| --- | --- |
| The payer cancels the cheque | Refused: NotHolder |
| Someone collects before the date | Refused: NotDue |
| A cheque is paid twice | Refused: NotOpen |
| We freeze or take cheque money | We can't: the contract has no admin, no pause and no upgrade |

## An agent you don't have to trust

![The Guardian agent during a drill: Blend is on ice and all the cash is back in the pool](docs/images/agent.png)

The Guardian agent checks Blend every few seconds and signs its own transactions. When Blend stops being active, it brings the savers' cash home; in our drills that takes about five seconds. The pool contract allows it exactly two moves, lend or bring back, and refuses any loan past half the pool or into a Blend pool in trouble. Cheque money never goes to Blend, and if the agent is down, anyone can bring the cash home. Set off the drill yourself on the [pool page](https://postdated-cyan.vercel.app/pool#agent).

## Your own AI agent can pay, and can't overspend

![The agent page: three cheques waiting for approval, then approved and written with one signature](docs/images/approval.jpg)

Give Claude, or any assistant that speaks MCP, an allowance: USDC set aside in a contract, with your limits on it. It makes one payment an hour on its own. For a second one, or a list, it asks, and nothing is written until you sign in your own wallet. The limits are the contract's, so they hold even if the assistant is fooled or its key is copied, and you can stop it at any time and get the rest back.

**To connect yours:** press **Agent** on the [agent page](https://postdated-cyan.vercel.app/agent) and paste what it copies into your assistant. It makes its own key and sends you a link; you set the limits and approve in your wallet. Then just ask: "Write a cheque for 40 USDC to G…, due in 30 days", or "Open a tab of 5 USDC for G…".

### Tabs: payments of a cent

![Two screens of the agent page: a tab open for one service with 5 USDC set aside, then ended, with 4.50 USDC back](docs/images/tab.jpg)

Agents buy small things: a price, a fact, a translation. A cheque for each would cost more in fees than it pays, so the agent opens a tab with that one service.

![How a tab works, in three rows. 1, open: your AI agent sets 5.00 USDC aside in the tab contract for one service. 2, use: each request goes straight to the service with a newly signed total, 0.01, 0.02, 0.03 up to 2.00, with no transaction and no fee. 3, close: the service sends the last total, the contract pays it 2.00 and the other 3.00 comes back to the allowance.](docs/images/tabs.png)

1. **Open.** It locks an amount once, say 5 USDC.
2. **Use.** With each request it signs the new total: 0.01, 0.02, 0.03. No transaction and no fee.
3. **Close.** The service collects the last total in one transaction, and the rest comes back.

In our testnet run an agent paid a web service 200 times from one tab. A tab counts toward the same limits as a cheque, and the owner can end one from the page. It is a one-way payment channel, a known idea; what we add is the owner's limits and approval around it.

## Built like a protocol, not a demo

- **Rules first.** The spec's rules were written as acceptance tests before the contracts. There are 292 contract tests, each named for what it must do or refuse, and the contracts are mutation tested.
- **Every claim has a proof.** The [proofs page](https://postdated-cyan.vercel.app/proofs) lists our main claims, each with the command that checks it. CI runs every contract test on every push, and a nightly job replays a cheque's whole life on testnet.
- **Open to build on.** MIT licensed, with a TypeScript SDK and generated contract bindings for marketplaces and payroll apps.

Three checks you can run now, with the [Stellar CLI](https://developers.stellar.org/docs/tools/cli):

```bash
# cheque 665, read from the contract. No key needed. status 1 = paid
stellar contract invoke --network testnet --send=no \
  --source-account GDKQJXJXCNOULKKSTSNCSRKZIB65LQU3YF7PWSALJF4SC2JJTC6YCTXC \
  --id CDI66HWGMCB36EYRYCFED4XZUZZRXPPBNAGKIRRPV324Q2LXZET6KFTJ \
  -- get --id 665

# try to cancel a cheque. Pick a Locked one on the cheques page, read it as above, and copy its payer.
# The contract answers Error(Contract, #5): NotHolder
stellar contract invoke --network testnet --send=no \
  --source-account PAYER \
  --id CDI66HWGMCB36EYRYCFED4XZUZZRXPPBNAGKIRRPV324Q2LXZET6KFTJ \
  -- release --id NUMBER --holder PAYER

# what the Guardian agent is doing right now, with its transactions
curl https://api-postdated.hirving.dev/api/guardian
```

## What we proved

<!-- proofs:start (generated by scripts/gen.mjs; do not edit) -->
- A cheque's USDC is locked on chain the moment it is written (`write_locks_the_exact_amount_and_numbers_cheques_from_one`)
- The payer can't cancel a cheque; only its holder can release it (`payer_cannot_cancel_a_cheque`)
- A 2,000 USDC cheque due in 30 days cashes for 1,988.56 at 7% a year (`quote_matches_the_spec_test_vector`)
- A cheque pays exactly once, to whoever holds it on the due date (`settle_pays_the_current_holder_exactly_once`)
- A saver who joins half-way through can't take the gain earned before they joined (`late_depositor_does_not_capture_earlier_accrual`)
- The pool refuses to put money into a Blend pool that is on ice, even when the Guardian agent asks (`parking_in_a_venue_that_is_on_ice_is_refused`)
- On testnet, the Guardian agent pulled the pool's cash out of a Blend v2 pool (Blend's own contracts, deployed by us) within one ledger of it going on ice ([tx 8e3afaf8…](https://stellar.expert/explorer/testnet/tx/8e3afaf82ac847e3677f75838c466259a192b396e77cc226f6d6096f09e50bcd))
- Cash now ends in a bank withdrawal through SDF's test anchor (SEP-24) ([tx cacb8904…](https://stellar.expert/explorer/testnet/tx/cacb89047a7cb58dc2c52c5671e531205f001ebf00a06b6e26b247b9a16e77c4) · [docs/bank-trace.json](docs/bank-trace.json))
- The whole life of a cheque runs on testnet: write, refused cancel, cash now, settle, saver withdraws ([docs/demo-trace.json](docs/demo-trace.json))
- One signature pays a team: 20 cheques in one transaction, and the contract refuses a 21st ([tx 843a290c…](https://stellar.expert/explorer/testnet/tx/843a290c24e79b37596711d605e2e168a871a63392c8b9d8c1b2225259864fdc))
- An AI agent writes one cheque an hour within its owner's limits. Past that, nothing is written until the owner signs, and then the whole list is ([tx 4159d128…](https://stellar.expert/explorer/testnet/tx/4159d128dccc20388ba9d4b4b9b53b2af826c54d64821435b8d7b66748c509c0))
- Two agents, played by a script, did a whole deal with only the tools we give an AI assistant: ask, pay, check the money is locked, cash early ([tx 83e75802…](https://stellar.expert/explorer/testnet/tx/83e75802b6704512efeb118a7c37abeebbc839e9f8575480828ad9e4dde1abac))
- An agent paid a web service 200 times, 0.01 USDC each, from one tab. The payments took no transaction, and the service collected them all in one ([tx 40dddf3a…](https://stellar.expert/explorer/testnet/tx/40dddf3a88d2be69b6d3cc1ab125e5ddbd5c1e5b2a21ef8e812ec27608e8096d))
- 292 contract tests: what must work, and what must be refused ([contracts](contracts))
- On 20 Dec 2026, one account owed 95% of all Blend debt ($11.77M of $12.34M) ([docs/research/blend-2026-12-20.md](docs/research/blend-2026-12-20.md))
<!-- proofs:end -->

## Contracts on Stellar testnet

| Contract | Address |
| --- | --- |
| Cheque | [CDI66HWGMCB36EYRYCFED4XZUZZRXPPBNAGKIRRPV324Q2LXZET6KFTJ](https://stellar.expert/explorer/testnet/contract/CDI66HWGMCB36EYRYCFED4XZUZZRXPPBNAGKIRRPV324Q2LXZET6KFTJ) |
| Cash now pool | [CABKKM77SUFHJYOOWC3XW54OQHZZ5DPEQKUZR3R5YRDW4JGGGMYZ7CVT](https://stellar.expert/explorer/testnet/contract/CABKKM77SUFHJYOOWC3XW54OQHZZ5DPEQKUZR3R5YRDW4JGGGMYZ7CVT) |
| Batch (team payments) | [CCL2LCIB2AONWEE6SHRU2BLSSZRTECVVASLM3DUMC76CMFSXKQJ6TNNK](https://stellar.expert/explorer/testnet/contract/CCL2LCIB2AONWEE6SHRU2BLSSZRTECVVASLM3DUMC76CMFSXKQJ6TNNK) |
| Allowance (AI agents) | [CCCLPU4PTBHWI62KX6KXVYUQCFPOBZWCB5OUTDQDD7VY6H7544JIJJK3](https://stellar.expert/explorer/testnet/contract/CCCLPU4PTBHWI62KX6KXVYUQCFPOBZWCB5OUTDQDD7VY6H7544JIJJK3) |
| Tab (tiny payments) | [CDXP4POAVA2H2232Y5POK3GI2MJVK5O2H7D2MROOHBBZJYKCEXSO7CE5](https://stellar.expert/explorer/testnet/contract/CDXP4POAVA2H2232Y5POK3GI2MJVK5O2H7D2MROOHBBZJYKCEXSO7CE5) |
| Blend v2 pool (our deployment) | [CCMWNPBPIMLAJ7J3WUDQPFQ2JILUOQZAZC5A4PW55RPCBCSQMPU5JYVK](https://stellar.expert/explorer/testnet/contract/CCMWNPBPIMLAJ7J3WUDQPFQ2JILUOQZAZC5A4PW55RPCBCSQMPU5JYVK) |

Built with Soroban (Rust), Circle's testnet USDC, Blend v2, SEP-10 and SEP-24, and TypeScript and React for the SDK, agent and app.

## How Postdated earns

The protocol keeps 10% of each discount, on chain, in the same transaction that pays the receiver; savers keep the other 90%. On a 2,000 USDC cheque cashed 30 days early, the receiver pays 11.44, savers earn 10.30 and the protocol earns 1.14. There is no token, no points and no emissions: every cent of yield comes from a real payment.

## Who it's for

- **Receivers:** freelancers, small studios and suppliers who are owed money on a date.
- **Payers who already hold the money:** marketplaces holding escrow, payroll apps, and grant programmes paying in tranches. Locking it in a cheque costs them nothing and wins them better terms.
- **Savers** who want a return backed by locked money, not by one borrower.
- **Builders:** wallets, marketplaces and payroll apps that add Postdated through the SDK.

## What's real today

| Live on testnet | Proved on testnet | Not yet |
| --- | --- | --- |
| Cheques, payment request links, team payments (20 cheques, one signature), Cash now, the savers' pool, the Guardian agent, allowances, tabs and tools for AI agents, the try page, wallet support | A cheque's whole life end to end; the agent's exit in one ledger; a SEP-24 bank withdrawal; 200 payments from one tab | An audit, a licensed bank partner, a public Blend pool, multisig keys |

It all runs on test money. We run the Blend pool ourselves so the drill can put it on ice, and nobody borrows from it, so lent cash earns nothing yet. One testnet day lasts 4 seconds, so a 30-day cheque settles in two minutes; the contracts take the day length at deploy and price identically at either value.

## What's next: from hackathon to mainnet

Postdated is built to keep running after judging. The path to mainnet uses the programmes Stellar already runs for teams that ship.

1. **January 2027: funding and audit.** Apply to the [SCF Build Award](https://stellar.gitbook.io/scf-handbook/scf-awards/build-award), which funds teams in milestones to bring projects to mainnet. SCF-funded financial protocols can then apply to the [Soroban Security Audit Bank](https://stellar.org/grants-and-funding/soroban-audit-bank). The contracts freeze for the audit, and we publish the threat model.
2. **Q1 2027: mainnet beta, with limits.** Audited contracts, Circle USDC, multisig behind the admin and Guardian keys, cheques capped at 5,000 USDC and the pool at 100,000 USDC. The Guardian agent lends only to a public Blend pool that passes its rules.
3. **Q2 2027: distribution.** The SDK on npm, the request links that already work on testnet brought to mainnet, and an integration for the Stellar Disbursement Platform so its hosts can send postdated payouts. First design partners: one marketplace and one payroll app.
4. **Q2 to Q3 2027: real cash-out.** A licensed anchor partner, so Cash now ends in a local bank account where freelancers earn in dollars and spend in local currency.
5. **After that: an open standard.** A SEP proposal so any Stellar wallet can show, hold and cash a Postdated cheque, followed by EURC cheques and cheques as collateral.

Four things that don't change on the way:

- The cheque contract stays without an admin, a pause or an upgrade.
- No token. Yield comes from real payments only.
- Testnet until audited, and limits on mainnet until the numbers earn their removal.
- Every public claim keeps its command on the proofs page.

## The short version

Invoices are promises. Postdated makes them money you can spend today, on a chain built for moving dollars, with contracts nobody can freeze.

**Write a cheque. Try to cancel it. Cash it early.** [postdated-cyan.vercel.app/try](https://postdated-cyan.vercel.app/try)
