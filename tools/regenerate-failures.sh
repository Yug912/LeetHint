#!/bin/bash
# tools/regenerate-failures.sh — regenerate the files the strict check failed for
# good (not optimal / wrong / too slow), telling the model what was wrong
# (logs/regen-notes.json), then strict-check the new versions and publish.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
cd "$ROOT" || exit 1
MODEL="${REGEN_MODEL:-glm-5.2}"   # Feature 5 rotates through models (tools/finish-remaining.mjs)
PORT="${REGEN_PORT:-8789}"
echo "=== $(date '+%Y-%m-%d %H:%M') regenerate-failures"
if ! curl -s -m 2 -o /dev/null http://localhost:$PORT/health; then
  ( while :; do node tools/adaption-proxy.mjs --port $PORT --model "$MODEL" >> logs/adaption-proxy.log 2>&1; sleep 2; done ) &
  PROXY=$!; trap 'kill $PROXY 2>/dev/null; pkill -f "adaption-proxy.mjs --port $PORT"' EXIT
  for _ in $(seq 1 30); do curl -s -m 2 -o /dev/null http://localhost:$PORT/health && break; sleep 1; done
fi
SLUGS=$(node -e 'console.log(Object.keys(require("./logs/regen-notes.json")).join(" "))')
ARGS=(); for s in $SLUGS; do ARGS+=(--only "$s"); done
node tools/prefill.mjs "${ARGS[@]}" --notes logs/regen-notes.json --worker http://localhost:$PORT --review --concurrency 4 --pace 0 --ignore-live --max 2>&1 | grep -v '^LeetHint:'
# Regenerated today → strict-check them again (only these; a pass lets them be published)
NEW=$(node -e '
  const fs=require("fs"),notes=require("./logs/regen-notes.json"),today=new Date().toISOString().slice(0,10);
  console.log(Object.keys(notes).filter(s=>{try{return JSON.parse(fs.readFileSync(`cache-site/cache/${s}.json`,"utf8")).generatedAt>=today && fs.statSync(`cache-site/cache/${s}.json`).mtimeMs > fs.statSync("logs/regen-notes.json").mtimeMs}catch{return false}}).join(" "))')
echo "regenerated: $(echo $NEW | wc -w | tr -d ' ') — strict-checking them"
ARGS=(); for s in $NEW; do ARGS+=(--only "$s"); done
[ ${#ARGS[@]} -gt 0 ] && node tools/strict-check.mjs "${ARGS[@]}" --concurrency 2 2>&1 | grep -v '^LeetHint:' | tail -60
node tools/publish-cache.mjs
echo "=== $(date '+%Y-%m-%d %H:%M') regenerate-failures end"
