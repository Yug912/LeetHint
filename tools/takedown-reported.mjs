#!/usr/bin/env node
// tools/takedown-reported.mjs — "Report wrong hint" and Fix with a failing test
// (the Worker's D1 reports table) → data/reported.json. Nothing is taken down
// on a report alone: someone may press it for fun. tools/strict-check.mjs
// re-checks every reported problem (with the user's failing test, if one was
// pasted, as an extra case). Only a CONFIRMED failure takes the file down;
// a file that passes goes to data/report-reviews.json for the owner to look at.
// Run hourly by the sync-cache GitHub Action (secrets CF_ACCOUNT_ID,
// CF_API_TOKEN with D1 → Read, D1_DATABASE_ID), which commits the result.
//
//   node tools/takedown-reported.mjs [--dry-run]

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPORTED = join(ROOT, 'data', 'reported.json');

export async function d1(sql, params) {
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

// { checkedAt, slugs: { slug: lastReportMs }, details: { slug: [{ reason, note, at }] } } — pure, tested
// rows: [{ slug, reason?, note?, created }] (or { slug, last } from older queries)
export function applyReports(list, rows, now) {
  const out = { checkedAt: now, slugs: { ...(list?.slugs || {}) }, details: { ...(list?.details || {}) } };
  const changed = [];
  for (const r of rows) {
    if (!/^[a-z0-9-]+$/.test(String(r.slug || ''))) continue;
    const at = Number(r.created ?? r.last) || now;
    if (!(out.slugs[r.slug] >= at)) { out.slugs[r.slug] = at; if (!changed.includes(r.slug)) changed.push(r.slug); }
    if (r.reason) {
      const seen = out.details[r.slug] || [];
      if (!seen.some(d => d.at === at && d.note === (r.note || ''))) {
        out.details[r.slug] = [...seen, { reason: String(r.reason), note: String(r.note || '').slice(0, 500), at }].slice(-5);
      }
    }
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
  const dry = process.argv.includes('--dry-run');
  const list = existsSync(REPORTED) ? JSON.parse(readFileSync(REPORTED, 'utf8')) : { checkedAt: 0, slugs: {} };
  const since = Math.max(0, (list.checkedAt || 0) - 3600 * 1000);   // an hour of overlap
  const rows = await d1('SELECT slug, reason, note, created FROM reports WHERE created > ? ORDER BY created', [since]);
  const { list: next, changed } = applyReports(list, rows, Date.now());
  if (!dry) writeFileSync(REPORTED, JSON.stringify(next, null, 1) + '\n');
  console.log(`${rows.length} report(s) since the last check, ${changed.length} problem(s) queued for the strict check (nothing taken down)${dry ? ' (dry run)' : ''}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch(e => { console.error(e.message); process.exit(1); });
