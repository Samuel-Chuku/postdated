#!/usr/bin/env bash
# Claude Code Stop hook: Claude can't finish a turn while the fast check fails.
input=$(cat)
# Don't loop: if Claude is already continuing because of this hook, let it stop.
if echo "$input" | grep -q '"stop_hook_active"[[:space:]]*:[[:space:]]*true'; then
  exit 0
fi
cd "$(dirname "$0")/.."
# Before the first contract exists (day-1 spike), there is nothing to check yet.
[[ -f contracts/cheque/Cargo.toml ]] || exit 0
log=$(mktemp)
if bash scripts/check.sh --fast >"$log" 2>&1; then
  rm -f "$log"
  exit 0
fi
{
  echo "scripts/check.sh --fast failed. Fix it before finishing (last 40 lines):"
  tail -n 40 "$log"
} >&2
rm -f "$log"
exit 2
