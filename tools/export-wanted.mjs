#!/usr/bin/env node
// tools/export-wanted.mjs — the problems users opened with no verified hint file
// yet (the Worker's D1 `wanted` table, POST /v1/wanted) → data/wanted.json, for
// the Mac's pre-fill to do first (tools/wanted.mjs). Run hourly by the
// sync-cache GitHub Action (same D1 read secrets as tools/takedown-reported.mjs).
import { writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { d1 } from './takedown-reported.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const since = Date.now() - 30 * 86400000;   // asked for in the last 30 days
const rows = await d1('SELECT slug, count, last FROM wanted WHERE last > ? ORDER BY count DESC, last DESC LIMIT 500', [since]);
const slugs = Object.fromEntries(rows.filter(r => /^[a-z0-9-]+$/.test(r.slug)).map(r => [r.slug, { count: r.count, last: r.last }]));
writeFileSync(join(ROOT, 'data', 'wanted.json'), JSON.stringify({ slugs }, null, 1) + '\n');
console.log(`${rows.length} wanted problem(s).`);
