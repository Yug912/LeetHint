#!/usr/bin/env node
// tools/takedown-reported.mjs — accuracy first: a hint file that a user reported
// ("Report wrong hint" → the Worker's D1 reports table) is taken off the site
// at once and listed in data/reported.json. tools/publish-cache.mjs only puts it
// back after tools/strict-check.mjs has verified it again AFTER the report.
// Run hourly by the sync-cache GitHub Action (secrets CF_ACCOUNT_ID,
// CF_API_TOKEN with D1 → Read, D1_DATABASE_ID), which commits the result.
//
//   node tools/takedown-reported.mjs [--out cache-site] [--dry-run]

import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPORTED = join(ROOT, 'data', 'reported.json');

async function d1(sql, params) {
  const { CF_ACCOUNT_ID, CF_API_TOKEN, D1_DATABASE_ID } = process.env;
  if (!CF_ACCOUNT_ID || !CF_API_TOKEN || !D1_DATABASE_ID) throw new Error('Set CF_ACCOUNT_ID, CF_API_TOKEN and D1_DATABASE_ID');
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/d1/database/${D1_DATABASE_ID}/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${CF_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql, params })
  });
  const body = await res.json();
  if (!body.success) throw new Error(`D1 query failed: ${JSON.stringify(body.errors)}`);
  return body.result[0].results;
}

// { checkedAt, slugs: { slug: lastReportMs } } — pure, tested
export function applyReports(list, rows, now) {
  const out = { checkedAt: now, slugs: { ...(list?.slugs || {}) } };
  const changed = [];
  for (const r of rows) {
    if (!/^[a-z0-9-]+$/.test(String(r.slug || ''))) continue;
    const last = Number(r.last) || now;
    if (!(out.slugs[r.slug] >= last)) { out.slugs[r.slug] = last; changed.push(r.slug); }
  }
  return { list: out, changed };
}

// May a reported file go live again? Only after a strict pass that came later
export function clearedAfterReport(file, reportedAt) {
  if (!reportedAt) return true;
  const at = Date.parse(file?.verified?.strict?.checkedAt || '');
  return file?.verified?.strict?.ok === true && at > reportedAt;
}

async function main() {
  const argv = process.argv.slice(2);
  const out = resolve(argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : join(ROOT, 'cache-site'));
  const dry = argv.includes('--dry-run');
  const list = existsSync(REPORTED) ? JSON.parse(readFileSync(REPORTED, 'utf8')) : { checkedAt: 0, slugs: {} };
  const since = Math.max(0, (list.checkedAt || 0) - 3600 * 1000);   // an hour of overlap
  const rows = await d1('SELECT slug, MAX(created) AS last FROM reports WHERE created > ? GROUP BY slug', [since]);
  const { list: next, changed } = applyReports(list, rows, Date.now());
  const indexFile = join(out, 'index.json');
  const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : null;
  let removed = 0;
  for (const slug of changed) {
    const f = join(out, 'cache', `${slug}.json`);
    if (existsSync(f)) {
      const file = JSON.parse(readFileSync(f, 'utf8'));
      if (clearedAfterReport(file, next.slugs[slug])) continue;
      if (!dry) rmSync(f);
      if (index?.slugs) delete index.slugs[slug];
      removed++;
      console.log(`taken down: ${slug}`);
    }
  }
  if (!dry) {
    writeFileSync(REPORTED, JSON.stringify(next, null, 1) + '\n');
    if (index && removed) writeFileSync(indexFile, JSON.stringify(index, null, 2) + '\n');
  }
  console.log(`${rows.length} reported problem(s) since the last check, ${removed} file(s) taken down${dry ? ' (dry run)' : ''}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch(e => { console.error(e.message); process.exit(1); });
