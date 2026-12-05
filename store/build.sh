#!/bin/sh
# store/build.sh — the Chrome Web Store / Edge Add-ons package.
# Copies only what the extension needs into dist/store/, removes the
# local-development host (http://localhost:8787/*) from the manifest, and zips
# it as dist/leethint-<version>.zip. Run from anywhere: sh store/build.sh
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT="$ROOT/dist/store"
rm -rf "$OUT"
mkdir -p "$OUT"
cd "$ROOT"
cp -R manifest.json background content sidepanel api icons "$OUT/"
# data/: only the two files the extension loads (the rest are the pre-fill Mac's job state)
mkdir -p "$OUT/data"
cp data/companies.json data/company-problems.json "$OUT/data/"
mkdir -p "$OUT/shared"
# Only the shared modules the extension imports (html-text.js is for tools/ and the Worker)
cp shared/prompts.js shared/problem-data.js shared/revision.js shared/patterns.js shared/complexity.js shared/insights.js "$OUT/shared/"
find "$OUT" -name '.DS_Store' -delete
node -e '
  const fs = require("fs"), f = process.argv[1];
  const m = JSON.parse(fs.readFileSync(f, "utf8"));
  m.host_permissions = m.host_permissions.filter(h => !h.startsWith("http://localhost"));
  fs.writeFileSync(f, JSON.stringify(m, null, 2) + "\n");
  console.log("version", m.version, "· hosts:", m.host_permissions.join(" "));
' "$OUT/manifest.json"
# Safety net: nothing secret or Mac-only may be packaged
if find "$OUT" \( -name '.dev.vars' -o -name '.env*' -o -name '*-state*.json' -o -name '*.py' -o -name '*.mjs' \) | grep -q .; then
  echo "Refusing to build: a dev/state file is in the package:"; find "$OUT" \( -name '.dev.vars' -o -name '.env*' -o -name '*-state*.json' -o -name '*.py' -o -name '*.mjs' \); exit 1
fi
if grep -rEl 'gsk_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|sk-or-v1-[a-f0-9]{20,}|re_[A-Za-z0-9]{20,}' "$OUT" | grep -q .; then
  echo "Refusing to build: something that looks like an API key is in the package"; exit 1
fi
VERSION=$(node -p 'require(process.argv[1]).version' "$OUT/manifest.json")
ZIP="$ROOT/dist/leethint-$VERSION.zip"
rm -f "$ZIP"
(cd "$OUT" && zip -qr "$ZIP" .)
echo "Built $ZIP ($(du -h "$ZIP" | cut -f1))"
