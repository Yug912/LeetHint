#!/bin/bash
# tools/prefill-nightly.sh — one pre-fill run (every 2 hours), then publish it.
#
# Starts a local Worker that uses ONLY the dev Groq key in backend/.dev.vars
# (--local --var PROVIDER_ORDER:groq: no Cloudflare login needed, and never
# Workers AI / Gemini on Yug's account, which live users share), runs tools/prefill.mjs inside its window (05:00–08:00 IST,
# tools/prefill.config.json), publishes ONLY the new hint files (and
# tools/needs-review.txt) to main with tools/publish-cache.mjs — Cloudflare Pages (project leethint)
# redeploys https://leethint.pages.dev on the push — and then checks that the
# new files are live (prefill.mjs --verify).
#
#   bash tools/prefill-nightly.sh                 # by hand: runs for up to ~2 hours
#   bash tools/prefill-nightly.sh --until 09:00   # a longer one-off run; extra flags go to prefill.mjs
#
# Scheduled by ~/Library/LaunchAgents/com.leethint.prefill.plist (tools/README.md).
# Logs: logs/prefill-YYYY-MM-DD.log (prefill.mjs) and logs/launchd.log (this
# script). Never prints an API key.

set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
cd "$ROOT" || exit 1
mkdir -p logs
echo "=== $(date '+%Y-%m-%d %H:%M %Z') prefill-nightly $* ==="

if [ ! -s backend/.dev.vars ]; then
  echo "backend/.dev.vars is missing — put a dev GROQ_API_KEY in it"; exit 1
fi

# Another pre-fill (a long manual run, or tools/prefill-all.sh between batches) → leave it alone
if pgrep -f "node tools/prefill.mjs" > /dev/null || pgrep -f "prefill-all.sh" > /dev/null; then
  echo "A pre-fill is already running — not starting a second one."; exit 0
fi

# Files the weekly sync Action published count as done (never touches the branch)
node tools/publish-cache.mjs --pull-only || echo "Could not fetch origin/main — continuing with the local files"

# With ADAPTION_API_KEY in backend/.dev.vars: Adaption (paid credits) through
# the local proxy, with the optimality review, 4 problems side by side.
# Without it: the local Worker with the free dev Groq key, one at a time.
STARTED=""
if grep -q '^ADAPTION_API_KEY=.' backend/.dev.vars; then
  PORT=8789
  node tools/adaption-proxy.mjs --port $PORT >> "$ROOT/logs/adaption-proxy.log" 2>&1 &
  STARTED=$!
  for _ in $(seq 1 30); do curl -s -m 2 -o /dev/null http://localhost:$PORT/health && break; sleep 1; done
  EXTRA=(--worker "http://localhost:$PORT" --review --concurrency 4 --pace 0 --max)
  stop_worker() { [ -n "$STARTED" ] && kill "$STARTED" 2>/dev/null; }
else
  # Local Worker on :8787, unless one is already running
  if ! curl -s -m 3 -o /dev/null http://localhost:8787/health; then
    (cd backend && npx wrangler dev --local --port 8787 --var PROVIDER_ORDER:groq > "$ROOT/logs/wrangler-dev.log" 2>&1) &
    STARTED=$!
    for _ in $(seq 1 60); do curl -s -m 3 -o /dev/null http://localhost:8787/health && break; sleep 2; done
  fi
  EXTRA=()
  stop_worker() {
    [ -n "$STARTED" ] && { pkill -P "$STARTED" 2>/dev/null; kill "$STARTED" 2>/dev/null; pkill -f "wrangler dev.*--port 8787" 2>/dev/null; }
  }
fi
trap stop_worker EXIT

# Scheduled every 2 hours (no flags): run until just before the next one
# (capped at 23:59). A run with no AI left stops after 5 busy replies in a row.
ARGS=("$@")
if [ $# -eq 0 ]; then
  END=$(( 10#$(date +%H) * 60 + 10#$(date +%M) + 115 ))
  [ "$END" -gt 1439 ] && END=1439
  ARGS=(--until "$(printf '%02d:%02d' $((END / 60)) $((END % 60)))")
fi
ARGS+=(${EXTRA[@]+"${EXTRA[@]}"})   # bash 3.2 + set -u: an empty array must not be expanded

# Problems users opened that had no verified hints (tools/wanted.mjs) go FIRST
git fetch -q origin main 2>/dev/null
WANTED=(); while read -r s; do [ -n "$s" ] && WANTED+=(--only "$s"); done < <(node tools/wanted.mjs --max 10 2>/dev/null)
if [ ${#WANTED[@]} -gt 0 ]; then
  echo "Asked for by users: $(( ${#WANTED[@]} / 2 )) problem(s) first"
  node tools/prefill.mjs "${WANTED[@]}" --ignore-live ${EXTRA[@]+"${EXTRA[@]}"} 2>&1 | grep -v '^LeetHint:'
  # anything those runs couldn't fully verify gets the strict check right away
  node tools/strict-check.mjs "${WANTED[@]}" --concurrency 2 --no-publish 2>&1 | grep -v '^LeetHint:' | tail -3
fi

# The client's own "LeetHint: ..." lines are noise here; the full log is in logs/
node tools/prefill.mjs "${ARGS[@]}" 2>&1 | grep -v '^LeetHint:'
stop_worker; STARTED=""

# Accuracy first: files the normal checks could not fully verify (a new design
# class, an "any valid answer" or in-place problem, a reported file) get the
# strict check before they can be published — two independent stress tests,
# test-strength checks, timing and an optimality review (tools/strict-check.mjs)
if [ -n "$(grep '^ADAPTION_API_KEY=.' backend/.dev.vars)" ] && ! pgrep -f "node tools/strict-check.mjs" > /dev/null; then
  node tools/strict-check.mjs --concurrency 1 --limit 15 --no-publish 2>&1 | grep -v '^LeetHint:' | tail -5
fi
# Feature 5: the last, hardest problems — whenever Groq has quota (Groq for
# Easy/Medium, another Adaption model for Hard, regenerate strict failures)
node tools/finish-remaining.mjs 2>&1 | grep -v '^LeetHint:' | tail -3

# Reported hints that passed every check → an email to leethint@gmail.com to review
node tools/email-reviews.mjs 2>&1 | tail -1

# What the confirmed wrong hints taught the pipeline (tools/lessons.mjs) → logs/lessons.md
node tools/lessons.mjs > /dev/null 2>&1 || true

# Publish: a commit of ONLY the new hint files on top of origin/main, made in a
# temporary worktree (tools/publish-cache.mjs) — local code changes are never pushed
if node tools/publish-cache.mjs; then
  # Pages takes ~1 min; wait up to 10 min for every new file to be live
  node tools/prefill.mjs --verify --wait 600 2>&1 | grep -v '^LeetHint:'
else
  echo "Publish failed — the files are still in cache-site/; run: node tools/publish-cache.mjs"
fi
