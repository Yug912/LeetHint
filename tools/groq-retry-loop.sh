#!/bin/bash
# tools/groq-retry-loop.sh — every 30 minutes, retry the Easy/Medium problems that
# keep failing on Adaption on Groq instead (tools/prefill-groq.sh), as far as the
# free tier's limit allows (it refills over the day). Stops when none are left.
# Hard problems need a bigger token budget than Groq's free tier accepts per request.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
cd "$ROOT" || exit 1
while :; do
  N=$(node -e '
    import("./tools/prefill.mjs").then(async p => {
      const fs = require("fs"), { PROMPT_VERSION } = await import("./shared/prompts.js");
      const s = JSON.parse(fs.readFileSync("data/prefill-state.json", "utf8"));
      const diff = Object.fromEntries((await p.listProblems()).map(q => [q.titleSlug, q.difficulty]));
      const has = slug => { try { return JSON.parse(fs.readFileSync(`cache-site/cache/${slug}.json`, "utf8")).promptVersion === PROMPT_VERSION; } catch { return false; } };
      const list = Object.entries(s.failed).filter(([k, v]) => v.attempts < 5 && !s.done[k] && diff[k] && diff[k] !== "Hard" && !has(k)).map(([k]) => k).reverse();
      fs.writeFileSync("logs/groq-slugs.txt", list.join("\n"));
      console.log(list.length);
    })' 2>/dev/null)
  echo "=== $(date '+%Y-%m-%d %H:%M') groq-retry-loop: ${N:-?} Easy/Medium problems still failing"
  [ "${N:-0}" = "0" ] && { echo "nothing left for Groq — done"; exit 0; }
  bash tools/prefill-groq.sh logs/groq-slugs.txt
  sleep 1800
done
