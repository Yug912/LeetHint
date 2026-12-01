// Report = verify first (tools/takedown-reported.mjs + tools/strict-check.mjs) — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyReports, clearedAfterReport } from '../tools/takedown-reported.mjs';
import { reportedCasesBlock } from '../tools/strict-check.mjs';
import { trustReason } from '../tools/trust.mjs';
import { looksLikeFailingTest } from '../sidepanel/extras.js';

test('new reports are recorded; a slug reported again later counts again', () => {
  const a = applyReports({ checkedAt: 0, slugs: {} }, [{ slug: 'two-sum', last: 100 }, { slug: '../x', last: 5 }], 200);
  assert.deepEqual(a.changed, ['two-sum']);
  assert.deepEqual(a.list.slugs, { 'two-sum': 100 });
  const b = applyReports(a.list, [{ slug: 'two-sum', last: 100 }], 300);
  assert.deepEqual(b.changed, []);
  assert.deepEqual(applyReports(b.list, [{ slug: 'two-sum', last: 250 }], 400).changed, ['two-sum']);
});

test('a reported file goes live again only after a strict pass that came later', () => {
  const at = Date.parse('2026-11-28T12:00:00Z');
  assert.equal(clearedAfterReport({ verified: { strict: { ok: true, checkedAt: '2026-11-28T13:00:00Z' } } }, at), true);
  assert.equal(clearedAfterReport({ verified: { strict: { ok: true, checkedAt: '2026-11-28T11:00:00Z' } } }, at), false);
  assert.equal(clearedAfterReport({ verified: { examples: '3/3', reviewed: 2 } }, at), false);
  assert.equal(clearedAfterReport({ verified: {} }, undefined), true);   // never reported
});

test('reports keep what the user pasted (reason, failing test), at most 5 per problem', () => {
  const rows = [{ slug: 'two-sum', reason: 'wrong_solution', note: 'Input: nums = [3,3], target = 6\nExpected: [0,1]', created: 10 },
                { slug: 'two-sum', reason: 'wrong_hint', note: 'hint 2 says sort', created: 20 }];
  const { list, changed } = applyReports({ checkedAt: 0, slugs: {} }, rows, 30);
  assert.deepEqual(changed, ['two-sum']);
  assert.equal(list.slugs['two-sum'], 20);
  assert.equal(list.details['two-sum'].length, 2);
  assert.match(list.details['two-sum'][0].note, /Expected: \[0,1\]/);
  // the same rows again (the hour of overlap) are not added twice
  assert.equal(applyReports(list, rows, 40).list.details['two-sum'].length, 2);
});

test('nothing is taken down on a report alone; only a confirmed failure is refused', () => {
  const tool = readFileSync(new URL('../tools/takedown-reported.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(tool, /rmSync/);
  const publish = readFileSync(new URL('../tools/publish-cache.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(publish, /clearedAfterReport\(/);
  const ok = { verified: { examples: '3/3', reviewed: 99 } };
  assert.match(trustReason({ verified: { ...ok.verified, strict: { ok: false, why: 'Mismatch', afterReport: true } } }), /failed the strict check/);
  assert.equal(trustReason({ verified: { strict: { ok: true } } }), '');
});

test("the user's failing test is added to the stress test as a clue, never as the answer", () => {
  assert.equal(reportedCasesBlock([]), '');
  const block = reportedCasesBlock(['Input: nums = [3,3], target = 6\nOutput: [1,0]\nExpected: [0,1]', '']);
  assert.match(block, /report 1/);
  assert.doesNotMatch(block, /report 2/);
  assert.match(block, /Ignore the user's "Output"\/"Expected"/);
});

test('Fix and "wrong solution" reports need a real failing test from LeetCode', () => {
  assert.equal(looksLikeFailingTest(''), false);
  assert.equal(looksLikeFailingTest('its wrong lol'), false);
  assert.equal(looksLikeFailingTest('Input: nums = [3,3], target = 6\nOutput: [1,0]\nExpected: [0,1]'), true);
  assert.equal(looksLikeFailingTest('Line 5: Char 3: error: expected ; after expression'), true);
  assert.equal(looksLikeFailingTest('Time Limit Exceeded'), true);
  const panel = readFileSync(new URL('../sidepanel/sidepanel.js', import.meta.url), 'utf8');
  assert.match(panel, /if \(!extras\.looksLikeFailingTest\(failure\)\)/);
});

test('all jobs share one publish gap (Cloudflare Pages: 500 builds a month)', () => {
  const src = readFileSync(new URL('../tools/publish-cache.mjs', import.meta.url), 'utf8');
  assert.match(src, /const MIN_GAP_MIN = 120;/);
  assert.match(src, /if \(!args\.has\('--now'\) && waitMin > 0\)/);
  assert.match(src, /writeFileSync\(LAST, JSON\.stringify\(\{ at: Date\.now\(\), what \}\)/);
});
