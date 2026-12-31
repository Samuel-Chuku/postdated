# Postdated tools for AI agents

An MCP server. It lets an assistant such as Claude ask to be paid, pay and get paid by cheque on Stellar testnet, in test USDC.

## Set up

```bash
pnpm install
pnpm --filter @postdated/mcp agent:open    # two testnet accounts and an allowance, about 30 seconds
claude mcp add postdated -- node "$PWD/packages/mcp/dist/main.mjs"
```

`agent:open` asks how much the agent can use, and shows the most each limit can be. To skip the questions, name what you want: `--deposit 1000 --per-cheque 100 --per-day 250 --days 30`.

| Command | What it does |
|---|---|
| `agent:limits` | Changes the limits. It asks, or changes only what you name, such as `--per-cheque 50` |
| `agent:close` | Stops the agent and returns what's left |

Limits are fixed on chain once an allowance is open, so `agent:limits` closes it and opens a new one with the same keys. The 24-hour count starts again, and your assistant needs a new session. The server gives the assistant no tool for any of this, and the agent's key can't do it: it takes the owner's.

With no key it still runs, read-only: `pnpm --filter @postdated/mcp build`, then the `claude mcp add` line.

## Tools

| Tool | What it does | Moves money |
|---|---|---|
| `my_account` | Address, USDC, and what the allowance still permits | No |
| `check_cheque` | Is the money locked, for whom, until when, and what it pays now | No |
| `my_cheques` | Cheques made out to this agent in about the last day | No |
| `request_payment` | A link that asks someone to pay this agent | No |
| `write_cheque` | Pay someone from the allowance | Yes |
| `cash_cheque` | Collect a cheque on its date, or slightly less before it | Yes |

## What holds the limits

The allowance contract does, not this server. The agent's key can only write cheques, up to the limits its owner set, until the owner closes the allowance. See Allowance in [the spec](../../spec/postdated.md).

- A cheque can't be cancelled, so the server refuses to send an identical one twice unless told to. It forgets when it restarts.
- Memos are written by strangers. The server tells the assistant never to pay because a memo says so, but the contract's limits are what bound a fooled one.
- Keys sit in `agent.env` and `owner.env`, ignored by git. An assistant that can read your files can read both, so keep this to testnet.

## Test

```bash
pnpm --filter @postdated/mcp test      # against a stand-in chain
pnpm --filter @postdated/e2e test:mcp  # two agents pay each other on testnet
```
