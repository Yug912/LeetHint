#!/bin/bash
# tools/prefill-all.sh — pre-fill EVERY free problem in one go with Adaption
# (paid credits, tools/adaption-proxy.mjs), with the optimality review, several
# problems side by side, publishing every batch. Groq and the live Worker are
# not used. Safe to stop (Ctrl-C) and start again: done problems are skipped.
#
#   bash tools/prefill-all.sh                 # everything left
#   REDO=1 bash tools/prefill-all.sh          # first redo the files made before the review existed
#   CONCURRENCY=6 BATCH=120 bash tools/prefill-all.sh
#
# Log: logs/prefill-all.log (this script) and logs/prefill-YYYY-MM-DD.log (each batch).

set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
cd "$ROOT" || exit 1
mkdir -p logs
CONCURRENCY="${CONCURRENCY:-6}"
BATCH="${BATCH:-120}"
PORT=8789
say() { echo "=== $(date '+%Y-%m-%d %H:%M:%S') $*"; }

grep -q '^ADAPTION_API_KEY=.' backend/.dev.vars || { echo "ADAPTION_API_KEY is missing from backend/.dev.vars"; exit 1; }
if pgrep -f "node tools/prefill.mjs" > /dev/null; then echo "A pre-fill is already running — stop it first."; exit 1; fi

# The proxy, restarted within 2 s if it ever stops
( while :; do node tools/adaption-proxy.mjs --port $PORT >> logs/adaption-proxy.log 2>&1; echo "proxy stopped — restarting" >> logs/adaption-proxy.log; sleep 2; done ) &
PROXY=$!
trap 'kill $PROXY 2>/dev/null; pkill -f "adaption-proxy.mjs --port $PORT"' EXIT
for _ in $(seq 1 30); do curl -s -m 2 -o /dev/null http://localhost:$PORT/health && break; sleep 1; done

publish() {
  # The live-check runs in the background: the next batch starts at once
  if node tools/publish-cache.mjs; then ( node tools/prefill.mjs --verify --wait 600 2>&1 | grep -v '^LeetHint:' | tail -2 ) &
  else say "publish failed — the files stay in cache-site/; next batch tries again"; fi
}
COMMON=(--worker "http://localhost:$PORT" --review --concurrency "$CONCURRENCY" --pace 0 --ignore-live --max)

say "prefill-all start (concurrency $CONCURRENCY, batches of $BATCH)"
node tools/publish-cache.mjs --pull-only || true

# 1. Files not reviewed with the current rules (verified.reviewed !== REVIEW_VERSION in tools/prefill-review.mjs = 2) — redone in batches
if [ "${REDO:-0}" = "1" ]; then
  while :; do
    SLUGS=$(node -e '
      const fs = require("fs"), dir = "cache-site/cache";
      const old = fs.readdirSync(dir).filter(f => /^[a-z0-9-]+\.json$/.test(f))
        .filter(f => { try { return JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8")).verified?.reviewed !== 2; } catch { return false; } })
        .map(f => f.slice(0, -5));
      console.log(old.slice(0, Number(process.argv[1])).join(" "));' "$BATCH")
    [ -z "$SLUGS" ] && break
    ARGS=(); for s in $SLUGS; do ARGS+=(--only "$s"); done
    say "redo ${#ARGS[@]} arg(s): $(echo $SLUGS | wc -w | tr -d ' ') file(s) made before the review"
    node tools/prefill.mjs "${ARGS[@]}" "${COMMON[@]}" 2>&1 | grep -v '^LeetHint:' | grep -E 'Summary|new cached|✗' | tail -8
    publish
    # Nothing improved in a whole batch (all failed) → don't loop forever
    LEFT=$(node -e 'const fs=require("fs"),d="cache-site/cache";console.log(fs.readdirSync(d).filter(f=>/^[a-z0-9-]+\.json$/.test(f)).filter(f=>{try{return JSON.parse(fs.readFileSync(`${d}/${f}`,"utf8")).verified?.reviewed!==2}catch{return false}}).length)')
    [ "$LEFT" -ge "$(echo $SLUGS | wc -w)" ] && { say "redo made no progress ($LEFT left) — moving on"; break; }
  done
fi

# 2. Everything not done yet, in priority order, BATCH problems per round
BUSY=0
while :; do
  OUT=$(node tools/prefill.mjs "${COMMON[@]}" --limit "$BATCH" --until 23:59 2>&1 | grep -v '^LeetHint:')
  echo "$OUT" | grep -E 'Summary|new cached|remaining' | tail -3
  publish
  # "queue empty" only means every remaining problem was tried once this round:
  # finished only when none is left to retry ("remaining 0")
  if echo "$OUT" | grep -q 'Summary (queue empty'; then
    if echo "$OUT" | grep -qE 'remaining 0 '; then say "all done"; break; fi
    say "round finished — $(echo "$OUT" | grep -oE 'remaining [0-9]+' | tail -1) still to retry"; continue
  fi
  if echo "$OUT" | grep -q 'end of the window'; then sleep 90; continue; fi          # 23:59 → carry on after midnight
  if echo "$OUT" | grep -q 'busy/429/5xx errors in a row'; then
    BUSY=$((BUSY + 1))
    [ "$BUSY" -ge 6 ] && { say "Adaption kept refusing (credits used up or down?) — stopping"; break; }
    say "Adaption busy — waiting 10 min (time $BUSY of 6)"; sleep 600; continue
  fi
  BUSY=0
done
curl -s http://localhost:$PORT/usage; echo
say "prefill-all end"
