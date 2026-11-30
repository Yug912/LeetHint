// Feature 4: Java / Python / JS translations tested before they are saved — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge, programFor } from '../tools/lang-examples.mjs';
import { langsToDo, retryNote, failureText, MAX_TRIES } from '../tools/translate-verify.mjs';

const trusted = { code: { cpp: 'class Solution {};' }, verified: { strict: { ok: true } } };

test('only verified files get translations; saved, given-up and untestable languages are skipped', () => {
  assert.deepEqual(langsToDo(trusted, {}), ['python3', 'javascript', 'java']);
  assert.deepEqual(langsToDo({ ...trusted, verified: { strict: { ok: true }, langs: { java: { ok: true } } } }, { python3: { tries: MAX_TRIES } }), ['javascript']);
  assert.deepEqual(langsToDo(trusted, { skipped: 'design problem' }), []);
  assert.deepEqual(langsToDo({ code: { cpp: 'x' }, verified: { strict: { ok: false } } }, {}), []);   // confirmed wrong C++: never translated
  assert.deepEqual(langsToDo({ code: { cpp: 'x' }, verified: {} }, {}), []);                           // not verified yet
  assert.deepEqual(langsToDo(trusted, {}, undefined, { java: 'x', python3: 'y' }), ['python3', 'java']);   // only what LeetCode offers
});

test('answers are judged like the C++ check (order-free when allowed, empty list = [])', () => {
  const setup = { meta: { return: { type: 'ListNode' } }, cases: [[1], [2]], expected: ['[]', '[1,2]'], raw: ['a', 'b'], statement: '' };
  assert.equal(judge(setup, ['null', '[1, 2]']).ok, true);
  const r = judge(setup, ['[]', '[2,1]']);
  assert.equal(r.ok, false);
  assert.match(failureText(r), /expected \[1,2\], got \[2,1\]/);
  assert.equal(judge({ ...setup, meta: { return: { type: 'integer[]' } }, mode: 'flat', expected: ['[]', '[1,2]'] }, ['[]', '[2,1]']).ok, true);
});

test('the retry tells the model what failed; programs call the right function', () => {
  assert.match(retryNote('java', { failures: [{ error: 'compile: error: cannot find symbol' }] }), /FAILED[\s\S]*cannot find symbol/);
  const meta = { name: 'twoSum', params: [{ name: 'nums', type: 'integer[]' }, { name: 'target', type: 'integer' }], return: { type: 'integer[]' } };
  assert.match(programFor('python3', 'class Solution: pass', meta, [[[2, 7], 9]]), /getattr\(Solution\(\), "twoSum"\)/);
  assert.match(programFor('javascript', 'var twoSum = () => 0;', meta, [[[2, 7], 9]]), /twoSum\(\.\.\.__a\)/);
  const java = programFor('java', 'import java.util.*;\npublic class Solution { }', meta, [[[2, 7], 9]]);
  assert.match(java, /^import java\.util\.\*;/);
  assert.doesNotMatch(java, /public class Solution/);   // one public class per file: Main
  assert.match(java, /String\[\] types = \{ "integer\[\]", "integer" \}/);
});

test('lists of linked lists / trees are built in every language (merge-k-sorted-lists)', async () => {
  const { execFileSync } = await import('node:child_process');
  const meta = { name: 'mergeKLists', params: [{ name: 'lists', type: 'ListNode[]' }], return: { type: 'ListNode' } };
  const py = programFor('python3', 'class Solution:\n    def mergeKLists(self, lists):\n        return lists[0].next', meta, [[[[1, 4, 5], [2, 6]]]]);
  assert.equal(execFileSync('python3', ['-c', py]).toString().trim(), '[4, 5]');
  const js = programFor('javascript', 'var mergeKLists = function(lists) { return lists[1]; };', meta, [[[[1, 4, 5], [2, 6]]]]);
  assert.equal(execFileSync(process.execPath, ['-e', js]).toString().trim(), '[2,6]');
});
