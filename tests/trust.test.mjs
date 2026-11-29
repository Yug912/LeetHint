// Only fully verified hint files go live (tools/trust.mjs) — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTrusted, trustReason } from '../tools/trust.mjs';

test('published only after every check', () => {
  assert.equal(isTrusted({ verified: { compiled: true, examples: '3/3', reviewed: 2 } }), true);
  assert.equal(isTrusted({ verified: { strict: { ok: true } } }), true);
  assert.equal(trustReason({ verified: { compiled: true, examples: '3/3' } }), 'no optimality review');
  assert.equal(trustReason({ verified: { compiled: true, reviewed: 2 } }), 'LeetCode examples not run');
  assert.equal(trustReason({ verified: { compiled: true, examples: '2/3', reviewed: 2 } }), 'LeetCode examples not run');
  assert.equal(isTrusted({ verified: { examples: '3/3', reviewed: 1 } }), false);
  assert.equal(isTrusted({ verified: { strict: { ok: false } } }), false);
  assert.equal(isTrusted({}), false);
});
