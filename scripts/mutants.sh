#!/usr/bin/env bash
# Mutation testing: every mutant of the cheque, pool, tap, batch, tab and allowance contracts must be caught by the workspace's
# tests (unit and acceptance). The mock venue is a test double and is skipped.
#   bash scripts/mutants.sh              everything (hours on a laptop)
#   bash scripts/mutants.sh 3/8          one shard of eight, as the nightly CI runs it
set -euo pipefail
cd "$(dirname "$0")/.."
shard=()
[[ -n "${1:-}" ]] && shard=(--shard "$1")
# Exit code 3 means nothing was missed but a mutant looped until the timeout: that counts as caught.
rc=0
cargo mutants --workspace --test-workspace=true -e 'contracts/mock-venue/**' --no-shuffle --timeout 120 -j "${MUTANTS_JOBS:-2}" "${shard[@]}" || rc=$?
[[ $rc == 3 ]] && rc=0
exit "$rc"
