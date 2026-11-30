#!/usr/bin/env node
// tools/wanted.mjs — which problems users asked for (data/wanted.json on
// origin/main, from tools/export-wanted.mjs) the pre-fill should do FIRST:
// free problems with no verified file here, most-asked first, a few tries each.
// Prints one slug per line (tools/prefill-nightly.sh passes them as --only).
//   node tools/wanted.mjs [--max 10]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isTrusted } from './trust.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const MAX_TRIES = 3;

// (pure, tested) wanted: { slug: { count, last } } · free: Set of free slugs ·
// verified(slug) → bool · tries: { slug: n } → slugs to do, most asked first
export function wantedToDo(wanted, { free, verified, tries = {}, max = 10 }) {
  return Object.entries(wanted || {})
    .filter(([s]) => /^[a-z0-9-]+$/.test(s) && free.has(s) && !verified(s) && (tries[s] || 0) < MAX_TRIES)
    .sort((a, b) => (b[1].count || 0) - (a[1].count || 0) || (b[1].last || 0) - (a[1].last || 0))
    .slice(0, max)
    .map(([s]) => s);
}

async function main() {
  const max = Number(process.argv[process.argv.indexOf('--max') + 1]) || 10;
  let wanted = {};
  try { wanted = JSON.parse(execFileSync('git', ['show', 'origin/main:data/wanted.json'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).slugs || {}; } catch { return; }
  if (!Object.keys(wanted).length) return;
  const { listProblems } = await import('./prefill.mjs');
  const free = new Set((await listProblems()).filter(q => !q.isPaidOnly).map(q => q.titleSlug));
  const verified = s => { try { return isTrusted(JSON.parse(readFileSync(join(ROOT, 'cache-site', 'cache', `${s}.json`), 'utf8'))); } catch { return false; } };
  const triesFile = join(ROOT, 'data', 'wanted-tries.json');
  const tries = existsSync(triesFile) ? JSON.parse(readFileSync(triesFile, 'utf8')) : {};
  const todo = wantedToDo(wanted, { free, verified, tries, max });
  for (const s of todo) tries[s] = (tries[s] || 0) + 1;
  writeFileSync(triesFile, JSON.stringify(tries, null, 1) + '\n');
  if (todo.length) console.log(todo.join('\n'));
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch(() => {});
