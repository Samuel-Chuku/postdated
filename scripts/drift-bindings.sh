#!/usr/bin/env bash
# Fails when packages/bindings no longer match the compiled contracts.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
status=0
# binding folder:wasm name
for pair in cheque:cheque pool:pool tap:tap batch:batch tab:tab allowance:allowance venue:mock_venue; do
  c=${pair%%:*}
  wasm="target/wasm32v1-none/release/postdated_${pair#*:}.wasm"
  [[ -f "$wasm" ]] || { echo "missing $wasm (run just build)"; exit 1; }
  stellar contract bindings typescript --wasm "$wasm" --output-dir "$tmp/$c" --overwrite >/dev/null
  if ! diff -r -q -x node_modules -x dist "$tmp/$c/src" "packages/bindings/$c/src" >/dev/null; then
    echo "bindings for $c are stale: run just build"
    status=1
  fi
done
exit $status
