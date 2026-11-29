// Report = takedown (tools/takedown-reported.mjs) — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyReports, clearedAfterReport } from '../tools/takedown-reported.mjs';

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
