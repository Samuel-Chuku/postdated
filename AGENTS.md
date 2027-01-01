# Postdated

USDC cheques on Stellar testnet: locked when written, paid on a date, cashable early.

## Run

Needs Node 22, pnpm and [just](https://github.com/casey/just). No keys, no `.env`.

```bash
pnpm install
just try        # http://localhost:5173, against the live testnet contracts
```

Or open https://postdated-cyan.vercel.app/try. No wallet needed.

## Verify

```bash
cargo test -p postdated-acceptance        # the promises (Rust only)
cargo test --workspace                    # every contract test
pnpm --filter @postdated/e2e test:testnet # a cheque's whole life on testnet
pnpm --filter @postdated/e2e test:mcp     # two agents pay each other with the tools
pnpm --filter @postdated/e2e test:tab     # 200 tiny payments from one tab
bash scripts/check.sh --fast              # what CI runs (also needs the Stellar CLI and wasm32v1-none)
```

## Find

| What | Where |
|---|---|
| Rules, errors, events | `spec/postdated.md`, the source of truth |
| Contracts | `contracts/` (`mock-venue` is a test double) |
| Contract ids | `deployments/testnet.json` |
| Claims with evidence | `proofs.json` |
| SDK, services, app | `packages/sdk`, `packages/services`, `apps/try` |
| Tools that let you pay by cheque (MCP) | `packages/mcp`, set up in its README |

## Change

- Never edit `tests/acceptance/`. Change the code to pass it.
- After changing a contract, run `just build`. After changing `proofs.json` or `deployments/`, run `just gen`. Don't edit what they generate.
- Testnet only. Never commit a key, and never open the `.env` files in `packages/mcp`.

## Not real yet

Test money, not audited. One testnet day is 4 seconds. The Blend pool is our own deployment with no borrowers, and the bank is SDF's test anchor.
