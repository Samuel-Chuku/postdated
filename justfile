set shell := ["bash", "-uc"]

default:
    @just --list

# Build every contract, then regenerate the TypeScript bindings
build:
    stellar contract build
    for c in cheque pool tap batch tab allowance; do stellar contract bindings typescript --wasm target/wasm32v1-none/release/postdated_$c.wasm --output-dir packages/bindings/$c --overwrite; done
    stellar contract bindings typescript --wasm target/wasm32v1-none/release/postdated_mock_venue.wasm --output-dir packages/bindings/venue --overwrite
    for c in cheque pool tap batch tab allowance venue; do (cd packages/bindings/$c && npm pkg set license=MIT); done
    pnpm install --frozen-lockfile # regenerating removes the bindings' node_modules

# Contract, acceptance and TypeScript tests
test:
    cargo test --workspace
    pnpm -r test

# What the Stop hook runs
check:
    bash scripts/check.sh --fast

# Deploy or redeploy to a network and rewrite deployments/<network>.json (idempotent)
deploy network="testnet":
    node scripts/deploy.mjs {{network}}
    node scripts/gen.mjs

# Swap Friendbot XLM into Circle testnet USDC and send it to the tap (default 20,000 USDC)
stock-tap amount="20000":
    node scripts/stock-tap.mjs {{amount}}

# Run the try page against deployments/testnet.json
try:
    pnpm --filter @postdated/try dev

# Keeper, guardian, house bot and demo admin API
services:
    docker compose -f packages/services/compose.yml up --build

# Put the testnet Blend pool on ice and record the guardian pulling the pool's cash out
demo-guardian:
    pnpm --filter @postdated/e2e test:guardian

# Regenerate README, submission and try-page claims from proofs.json
gen:
    node scripts/gen.mjs
