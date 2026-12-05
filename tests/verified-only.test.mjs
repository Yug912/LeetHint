// Verified-only mode (api/config.js VERIFIED_ONLY) — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fetchVerifiedHints } from '../api/ai.js';
import { VERIFIED_ONLY } from '../api/config.js';

const file = { slug: 'two-sum', promptVersion: 'p9', hints: ['a', 'b', 'c', 'd'], code: { cpp: 'class Solution {};' }, tc: 'O(n)', sc: 'O(n)' };
const reply = (status, body) => async () => new Response(body === undefined ? '' : JSON.stringify(body), { status });

test('a verified file, no file (404) and no connection are told apart', async () => {
  assert.equal(VERIFIED_ONLY, true);
  const ok = await fetchVerifiedHints('two-sum', { fetchFn: reply(200, file) });
  assert.equal(ok.hints.source, 'static');
  assert.equal(ok.hints.hint1, 'a');
  assert.deepEqual(await fetchVerifiedHints('two-sum', { fetchFn: reply(404) }), { missing: true });
  assert.deepEqual(await fetchVerifiedHints('two-sum', { fetchFn: reply(503), sleep: async () => {} }), { offline: true });
  assert.deepEqual(await fetchVerifiedHints('two-sum', { fetchFn: async () => { throw new Error('down'); }, sleep: async () => {} }), { offline: true });
  assert.deepEqual(await fetchVerifiedHints('two-sum', { fetchFn: reply(200, { hints: ['x'] }) }), { missing: true });   // broken file: not shown
  assert.deepEqual(await fetchVerifiedHints('../x', { fetchFn: reply(200, file) }), { missing: true });
});

test('a verified file always wins; without one the AI answers live, marked "Not verified yet"', async () => {
  const { LIVE_FALLBACK } = await import('../api/config.js');
  assert.equal(LIVE_FALLBACK, true);
  const src = readFileSync(new URL('../sidepanel/sidepanel.js', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('async function loadVerifiedHints'), src.indexOf('// Hints are cached but hint 5 is empty'));
  assert.match(src, /if \(VERIFIED_ONLY && await loadVerifiedHints\(myId, problem, cacheKey\)\) return;/);
  assert.doesNotMatch(fn, /generateHints|validateSolutionCode|route\(/);   // the verified path itself never asks the AI
  assert.match(fn, /if \(LIVE_FALLBACK\) return false;/);
  // the banner: hidden for verified hints, shown before the live path
  const load = src.slice(src.indexOf('async function loadHints'), src.indexOf('async function loadVerifiedHints'));
  assert.ok(load.indexOf('DOM.unverified.hidden = true') < load.indexOf('loadVerifiedHints('));
  assert.ok(load.indexOf('DOM.unverified.hidden = false') > load.indexOf('loadVerifiedHints('));
  const html = readFileSync(new URL('../sidepanel/sidepanel.html', import.meta.url), 'utf8');
  assert.match(html, /id="unverified-banner"[^>]*hidden>\s*<span id="unverified-text">⚠️ Not verified yet/);
  // SQL / shell / pandas problems are never pre-filled: no request, and the banner says so honestly
  const panel = readFileSync(new URL('../sidepanel/sidepanel.js', import.meta.url), 'utf8');
  assert.match(panel, /if \(isVerifiable\(problem\)\) requestVerified\(problem\.slug\)/);
  assert.match(panel, /\/\^\(algorithms\|concurrency\)\$\/i/);
});

test('a hint file Pages answers with 500 is retried (3 more times, ?r= to skip a cached error); 404 is final', async () => {
  let calls = [];
  const flaky = async url => { calls.push(url); return calls.length < 3 ? new Response('', { status: 500 }) : new Response(JSON.stringify(file), { status: 200 }); };
  const r = await fetchVerifiedHints('two-sum', { fetchFn: flaky, sleep: async () => {} });
  assert.ok(r.hints, 'loaded after two 500s');
  assert.deepEqual(calls.map(u => u.split('/').pop()), ['two-sum.json', 'two-sum.json?r=1', 'two-sum.json?r=2']);
  calls = [];
  const gone = async url => { calls.push(url); return new Response('', { status: 404 }); };
  assert.deepEqual(await fetchVerifiedHints('two-sum', { fetchFn: gone, sleep: async () => {} }), { missing: true });
  assert.equal(calls.length, 1);
});
