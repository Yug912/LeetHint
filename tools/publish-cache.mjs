#!/usr/bin/env node
// tools/publish-cache.mjs — publish pre-filled hint files without touching
// the local branch or any uncommitted work.
//
//   node tools/publish-cache.mjs              # bring origin's files in, then publish ours
//   node tools/publish-cache.mjs --pull-only  # only bring origin's files in (start of a run)
//   node tools/publish-cache.mjs --dry-run    # say what would happen
//   node tools/publish-cache.mjs --now        # publish now, even within the 2-hour gap (Pages build limit)
//
// 1. Pull in: every cache-site/cache/<slug>.json on origin/main that is
//    missing here, or older than the current prompt version here, is written
//    into the working tree, so the pre-fill counts it as done (the weekly
//    sync Action publishes some).
// 2. Publish: in a temporary worktree at origin/main, copy every local file
//    at the current prompt version that origin lacks or has at an older
//    version, merge index.json and tools/needs-review.txt, commit ONLY those
//    paths and push to main. Cloudflare Pages redeploys on the push.
// 3. Gate (accuracy first, tools/trust.mjs): only files that passed every
//    check go live. A file on origin that did not (no LeetCode examples run,
//    no optimality review, no strict check, or a user report CONFIRMED by the
//    strict check) is TAKEN DOWN in the same commit and kept locally until
//    it is verified (regenerated, for a confirmed failure).
// The local branch, its commits and uncommitted changes are never used, so a
// dirty or out-of-date checkout can't cause conflicts or push code by mistake.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { PROMPT_VERSION } from '../shared/prompts.js';
import { isTrusted } from './trust.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = 'cache-site/cache';
const args = new Set(process.argv.slice(2));
const dry = args.has('--dry-run');
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const versionOf = text => { try { return JSON.parse(text).promptVersion || ''; } catch { return ''; } };
// A file the strict check flagged (data/strict-results.json ok:false) stays off
// the site even if it passed the normal checks — until a strict pass
const strictPath = join(ROOT, 'data', 'strict-results.json');
const strictFailed = new Set(Object.entries(existsSync(strictPath) ? JSON.parse(readFileSync(strictPath, 'utf8')) : {}).filter(([, r]) => r && r.ok === false).map(([s]) => s));
const slugOf = f => f.slice(CACHE.length + 1, -5);
// A report alone changes nothing here: tools/strict-check.mjs re-checks the
// problem and writes verified.strict.ok = false into the file only when the
// failure is confirmed (isTrusted then refuses it and it is taken down below)
const trusted = (text, f) => { try { const j = JSON.parse(text); return isTrusted(j) && (j.verified?.strict?.ok === true || !strictFailed.has(slugOf(f))); } catch { return false; } };

git(ROOT, 'fetch', '-q', 'origin', 'main');

// ── 1. pull in ──
const remoteFiles = git(ROOT, 'ls-tree', '--name-only', 'origin/main', `${CACHE}/`).split('\n').filter(f => f.endsWith('.json'));
let pulled = 0;
for (const f of remoteFiles) {
  const local = join(ROOT, f);
  const mine = existsSync(local) ? versionOf(readFileSync(local, 'utf8')) : null;
  if (mine === PROMPT_VERSION) continue;
  const theirs = git(ROOT, 'show', `origin/main:${f}`);
  if (mine !== null && versionOf(theirs) !== PROMPT_VERSION) continue;   // neither is current: keep ours
  if (!dry) writeFileSync(local, theirs);
  pulled++;
}
console.log(`Pulled in ${pulled} file(s) from origin/main${dry ? ' (dry run)' : ''}.`);
if (args.has('--pull-only')) process.exit(0);

// ── 2. publish (trusted files only) and take down untrusted ones ──
const remote = new Set(remoteFiles);
const untrustedLocal = [];
const toPublish = readdirSync(join(ROOT, CACHE)).filter(n => /^[a-z0-9-]+\.json$/.test(n)).map(n => `${CACHE}/${n}`).filter(f => {
  const text = readFileSync(join(ROOT, f), 'utf8');
  if (versionOf(text) !== PROMPT_VERSION) return false;
  if (!trusted(text, f)) { untrustedLocal.push(f); return false; }
  if (!remote.has(f)) return true;
  return git(ROOT, 'show', `origin/main:${f}`) !== text;   // a verified replacement goes live too
});
const toRemove = remoteFiles.filter(f => !trusted(git(ROOT, 'show', `origin/main:${f}`), f) && !toPublish.includes(f));
console.log(`${untrustedLocal.length} local file(s) wait for the strict check (not published).`);
if (!toPublish.length && !toRemove.length) { console.log('Nothing new to publish.'); process.exit(0); }
console.log(`${toPublish.length} file(s) to publish, ${toRemove.length} unverified file(s) to take down${dry ? ' (dry run)' : ''}` +
            (dry ? ': ' + [...toPublish, ...toRemove.map(f => '-' + f)].slice(0, 10).join(', ') : ''));
if (dry) process.exit(0);

// Cloudflare Pages: every push to main is a build, and the free plan has 500 a month.
// All the jobs (pre-fill, strict check, translations, brute force, Feature 5) share ONE
// gap: at most one publish every MIN_GAP_MIN minutes; a job that asks sooner leaves its
// files for the next publish (they are kept locally and go out together). --now skips it.
const MIN_GAP_MIN = 120;
const LAST = join(ROOT, 'data', 'last-publish.json');
const lastAt = (() => { try { return JSON.parse(readFileSync(LAST, 'utf8')).at || 0; } catch { return 0; } })();
const waitMin = Math.ceil((lastAt + MIN_GAP_MIN * 60000 - Date.now()) / 60000);
if (!args.has('--now') && waitMin > 0) {
  console.log(`Waiting to publish: the last one was under ${MIN_GAP_MIN} min ago (Pages build limit) — these go out with the next publish in ~${waitMin} min.`);
  process.exit(0);
}

for (let attempt = 1; ; attempt++) {
  const dir = mkdtempSync(join(tmpdir(), 'leethint-publish-'));
  try {
    git(ROOT, 'fetch', '-q', 'origin', 'main');
    git(ROOT, 'worktree', 'add', '-q', '--detach', dir, 'origin/main');
    for (const f of toPublish) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), readFileSync(join(ROOT, f))); }
    for (const f of toRemove) rmSync(join(dir, f), { force: true });
    // index.json: origin's entries + ours
    const idxPath = join(dir, 'cache-site/index.json');
    const index = existsSync(idxPath) ? JSON.parse(readFileSync(idxPath, 'utf8')) : { slugs: {} };
    index.promptVersion = PROMPT_VERSION;
    index.slugs ||= {};
    for (const f of toPublish) index.slugs[f.slice(CACHE.length + 1, -5)] = PROMPT_VERSION;
    for (const f of toRemove) delete index.slugs[f.slice(CACHE.length + 1, -5)];
    writeFileSync(idxPath, JSON.stringify(index, null, 2) + '\n');
    const paths = [...toPublish, 'cache-site/index.json'];
    // needs-review.txt: add our lines that origin doesn't have
    const review = join(ROOT, 'tools/needs-review.txt');
    if (existsSync(review)) {
      const target = join(dir, 'tools/needs-review.txt');
      const have = new Set(existsSync(target) ? readFileSync(target, 'utf8').split('\n') : []);
      const add = readFileSync(review, 'utf8').split('\n').filter(l => l && !have.has(l));
      if (add.length) { writeFileSync(target, [...have].filter(Boolean).concat(add).join('\n') + '\n'); paths.push('tools/needs-review.txt'); }
    }
    git(dir, 'add', '-A', '--', ...paths, ...toRemove);
    // Another publish (the main run's) already pushed exactly these files
    if (!git(dir, 'status', '--porcelain').trim()) { console.log('Already live — nothing to commit.'); break; }
    const what = [toPublish.length && `${toPublish.length} hint file(s)`, toRemove.length && `took down ${toRemove.length} unverified`].filter(Boolean).join(', ');
    git(dir, 'commit', '-q', '-m', `Pre-fill: ${what} (${new Date().toISOString().slice(0, 10)})`);
    git(dir, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
    writeFileSync(LAST, JSON.stringify({ at: Date.now(), what }) + '\n');
    console.log(`Pushed to main: ${what} — Pages is redeploying.`);
    break;
  } catch (e) {
    const msg = String(e.stderr || e.message).trim().split('\n').slice(-2).join(' ');
    if (attempt >= 3) { console.error(`Publish failed: ${msg}`); process.exitCode = 1; break; }
    console.log(`Publish attempt ${attempt} failed (${msg}) — retrying on the latest main`);
  } finally {
    try { git(ROOT, 'worktree', 'remove', '--force', dir); } catch { rmSync(dir, { recursive: true, force: true }); }
  }
}
