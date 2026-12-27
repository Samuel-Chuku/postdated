#!/usr/bin/env bash
# One check for the Stop hook, CI and local runs.
#   bash scripts/check.sh --fast   format, lint, tests, drift (Stop hook and every push)
#   bash scripts/check.sh          adds mutation testing, testnet end to end, external links (nightly)
#   bash scripts/check.sh --release  also fails while any public claim has no evidence (before submitting)
set -uo pipefail
cd "$(dirname "$0")/.."

FAST=0
RELEASE=0
[[ "${1:-}" == "--fast" ]] && FAST=1
[[ "${1:-}" == "--release" ]] && RELEASE=1
failed=()

run() {
  local name="$1"; shift
  printf '== %s\n' "$name"
  if ! "$@"; then
    failed+=("$name")
  fi
}

run "rust format"            cargo fmt --all -- --check
run "rust lint"              cargo clippy --workspace --all-targets -- -D warnings
run "contract + acceptance"  cargo test --workspace --quiet
run "contracts build"        stellar contract build
run "bindings match wasm"    bash scripts/drift-bindings.sh
run "errors match spec"      node scripts/drift.mjs errors
run "one DAY_SECONDS"        node scripts/drift.mjs day-seconds
run "deployments registry"   node scripts/drift.mjs deployments
run "env vars in .env.example" node scripts/drift.mjs env
run "doc commands exist"     node scripts/drift.mjs commands
run "local links resolve"    node scripts/drift.mjs links
run "generated blocks fresh" node scripts/gen.mjs --check
run "typescript tests"       pnpm -r --silent test

if [[ $FAST -eq 0 ]]; then
  # The mock venue is a test double; every other contract's mutants must be caught by the workspace's tests.
  # CI runs this as parallel shards in its own job (SKIP_MUTANTS=1 here); locally it takes hours.
  [[ "${SKIP_MUTANTS:-0}" == 1 ]] || run "mutation testing" bash scripts/mutants.sh
  run "testnet end to end"   pnpm --filter @postdated/e2e test:testnet
  run "demo trace fresh"     node scripts/drift.mjs demo-trace
  run "all links, strict"    node scripts/drift.mjs links --external --strict
fi
if [[ $RELEASE -eq 1 ]]; then
  run "proofs have evidence" node scripts/gen.mjs --check --strict
fi

if [[ ${#failed[@]} -gt 0 ]]; then
  printf '\nFAILED: %s\n' "${failed[*]}"
  exit 1
fi
printf '\nAll checks passed.\n'
