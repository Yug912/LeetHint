#!/bin/bash
# tools/prefill-groq.sh — a second pre-fill beside prefill-all.sh: the problems
# that keep failing on Adaption, retried on Groq (dev key, local Worker on :8787,
# Groq only). Its own state file (data/prefill-state-groq.json), so the two runs
# never overwrite each other. Files it writes still need the strict check
# (no Adaption optimality review here) before tools/publish-cache.mjs publishes them.
#   bash tools/prefill-groq.sh <file with one slug per line>
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
cd "$ROOT" || exit 1
echo "=== $(date '+%Y-%m-%d %H:%M') prefill-groq"
if ! curl -s -m 3 -o /dev/null http://localhost:8787/health; then
  (cd backend && npx wrangler dev --local --port 8787 --var PROVIDER_ORDER:groq > "$ROOT/logs/wrangler-dev.log" 2>&1) &
  for _ in $(seq 1 60); do curl -s -m 3 -o /dev/null http://localhost:8787/health && break; sleep 2; done
fi
ARGS=(); while read -r s; do [ -n "$s" ] && ARGS+=(--only "$s"); done < "$1"
PREFILL_STATE=data/prefill-state-groq.json node tools/prefill.mjs "${ARGS[@]}" --worker http://localhost:8787 --concurrency 2 --pace 5 --ignore-live 2>&1 | grep -v '^LeetHint:'
pkill -f "wrangler dev.*--port 8787"
echo "=== $(date '+%Y-%m-%d %H:%M') prefill-groq end"
