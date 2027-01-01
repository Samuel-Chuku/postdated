# Postdated tools for AI agents

An MCP server. It lets an assistant such as Claude ask to be paid, pay and get paid by cheque on Stellar testnet, in test USDC.

## Set up

```bash
pnpm install
pnpm --filter @postdated/mcp agent:connect   # makes the agent's key and prints a link
claude mcp add postdated -- node "$PWD/packages/mcp/dist/main.mjs"
```

Open the link in the browser that has your wallet, choose the limits and approve. The command waits, finds the allowance on chain and saves its number. The agent's key stays on your computer and yours stays in your wallet. Change the limits or stop the agent on the same page (`/agent`); a running assistant follows by itself.

The link opens the live site. For a page running on your computer, set `POSTDATED_SITE`, such as `POSTDATED_SITE=http://localhost:5173`.

### More than one agent

Give each one a name: `pnpm --filter @postdated/mcp agent:connect --name research`. It gets its own key and allowance, and the command prints the line that adds it to Claude Code. The server reads the name from `POSTDATED_AGENT`.

### Without a wallet

`agent:open` makes an owner key on your computer too, opens an allowance, and needs no browser. It asks how much the agent can use, and shows the most each limit can be. To skip the questions, name what you want: `--deposit 1000 --per-cheque 100 --per-day 250 --days 30`.

| Command | What it does |
|---|---|
| `agent:limits` | Changes the limits. It asks, or changes only what you name, such as `--per-cheque 50` |
| `agent:requests` | Shows what the agent asks for, and approves or declines it |
| `agent:close` | Stops the agent and returns what's left |

Limits are fixed on chain once an allowance is open, so `agent:limits`, like the page, closes it and opens a new one for the same agent. The 24-hour count starts again. After `agent:limits` your assistant needs a new session. The server gives the assistant no tool for any of this, and the agent's key can't do it: it takes the owner's.

With no key it still runs, read-only: `pnpm --filter @postdated/mcp build`, then the `claude mcp add` line.

## Tools

| Tool | What it does | Moves money |
|---|---|---|
| `my_account` | Address, USDC, and what the allowance still permits | No |
| `check_cheque` | Is the money locked, for whom, until when, and what it pays now | No |
| `my_cheques` | Cheques made out to this agent in about the last day | No |
| `request_payment` | A link that asks someone to pay this agent | No |
| `write_cheque` | Pay someone from the allowance, or ask the owner when it isn't the first within an hour | Yes |
| `write_cheques` | Ask the owner to approve 2 to 20 cheques at once | Once approved |
| `check_request` | Whether the owner approved or declined | No |
| `cash_cheque` | Collect a cheque on its date, or slightly less before it | Yes |
| `open_tab` | Lock an amount for one service, for many tiny payments | Yes |
| `pay_from_tab` | Sign one payment from a tab: instant, no transaction, no fee | Signs for it |
| `take_tab_payment` | For a service: check a payment and keep it, before doing the work | No |
| `my_tabs` | Tabs this agent pays from, and tabs that pay it | No |
| `end_tab` | For a service: collect everything earned. For the payer: start getting the rest back | Yes |

## Cheques for jobs, tabs for tiny requests

A cheque costs a network fee to write, so it makes no sense for 0.01 USDC a question. A tab does that:

1. **Open.** The agent locks, say, 5 USDC for one service, in one transaction. To your limits that is one cheque of 5 USDC, even if most of it comes back.
2. **Use.** For each request the agent signs the new total: 0.01, 0.02, 0.03. No transaction and no fee. The service checks the signature, then answers.
3. **Close.** The service sends only the last total. It gets that much, and the rest returns to the allowance.

The agent can't sign for more than the tab holds, and nobody but that service can be paid from it. If the agent or its owner ends a tab first, the service gets 120 seconds (on testnet) to collect. The owner can do the same from the agent's page: **End tab**, then **Bring … USDC back** once the time is over. The rest goes to the allowance. This server looks every 15 seconds and collects by itself, but only while it runs: a service that is offline for all of it can lose what it hasn't collected.

To see it, set up a second agent as the service. It needs no allowance, so stop the command once it has printed its link:

```bash
pnpm --filter @postdated/mcp agent:connect --name shop
claude mcp add postdated-shop --env POSTDATED_AGENT=shop -- node "$PWD/packages/mcp/dist/main.mjs"
```

| Say to | This |
|---|---|
| the shop | "What's your Postdated address? You sell one-line facts for 0.01 USDC each. Take a tab payment before each answer." |
| your agent | "Open a tab of 1 USDC for G… and sign a payment of 0.01 from it." |
| the shop | "Here is my payment: tab.… Give me a fact." |
| the shop | "End the tab and collect what you earned." |

A web service takes the same payments with the SDK, in a header or anywhere else a line of text fits:

```ts
const pay = readTabPayment(request.headers["x-tab-payment"]);
const tab = await pd.getTab(pay.tab); // read it again now and then: a payer may start leaving
earned += checkTabPayment(pd.net, tab, pay, { me, had: earned, price: usdc("0.01") }); // throws if it isn't paid
```

Keep the last payment somewhere safe. `pd.endTab(me, pay.tab, pay)` turns it into money. The last totals of this server's own tabs are in `tabs-….json` beside the keys, which git ignores; they hold no secret.

This is a one-way payment channel, a known idea. The contract is [contracts/tab](../../contracts/tab), tested but not audited.

## When it needs your approval

The agent can write one cheque or open one tab an hour on its own. For anything more it can only send you a request, which moves no money:

- another cheque or tab within an hour, however it's asked for;
- a list of cheques (`write_cheques`), always;
- a cheque that takes one account past your limit for one cheque within 24 hours, so a large payment can't be cut into small ones.

The assistant gives you a link to the agent's page (`/agent`), which shows every account, amount and memo. **Approve request** is one signature in your wallet and does the whole list, or none of it. **Decline request** writes nothing. The assistant sees your answer with `check_request`.

- Your limits still apply. A request over one is refused before it reaches you, and an approval can't go past one.
- Your signature names one request and its total. If the agent sends another list meanwhile, the old signature doesn't fit it.
- One request waits at a time, for 7 days.

The one-an-hour and one-account rules and the approval are the contract's, so they hold even if someone copies the agent's key and skips the server.

If the owner's key is on your computer (`agent:open`), answer in the terminal with `agent:requests`.

## What holds the limits

The allowance contract does, not this server. The agent's key can only write cheques, open tabs and ask for more, up to the limits its owner set, until the owner closes the allowance. See Allowance in [the spec](../../spec/postdated.md).

- A cheque can't be cancelled, so the server refuses to send an identical one twice unless told to. It forgets when it restarts.
- Memos are written by strangers. The server tells the assistant never to pay because a memo says so, but the contract's limits are what bound a fooled one.
- With `agent:connect`, only the agent's key is on your computer, in `agent.env`. With `agent:open`, the owner's is too, in `owner.env`. Git ignores both files, but an assistant that can read your files can read them, so keep this to testnet.
- Anyone can open an allowance that names your agent. The server uses only the ones from the wallet you connected.

## Test

```bash
pnpm --filter @postdated/mcp test      # against a stand-in chain
pnpm --filter @postdated/e2e test:mcp  # two agents pay each other on testnet
pnpm --filter @postdated/e2e test:tab  # 200 requests to a web service, paid from one tab
pnpm --filter @postdated/e2e test:tab-page  # one agent buys from another by tab while the wallet watches; needs the page and Chrome
pnpm --filter @postdated/e2e test:agent-page  # a wallet sets an agent's limits on the page; needs `just try` or TRY_URL, and Chrome
```
