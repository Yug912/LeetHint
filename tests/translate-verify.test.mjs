// Feature 4: Java / Python / JS translations tested before they are saved — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge, programFor, emptyNodes } from '../tools/lang-examples.mjs';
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

test('empty linked lists inside a returned list count as [] (split-linked-list-in-parts)', () => {
  assert.deepEqual(emptyNodes([[1], null, null], 'ListNode[]'), [[1], [], []]);
  assert.deepEqual(emptyNodes([null], 'list<TreeNode>'), [[]]);
  assert.deepEqual(emptyNodes([1, null], 'integer[]'), [1, null]);   // other types untouched
  const setup = { meta: { return: { type: 'ListNode[]' } }, cases: [[1]], expected: ['[[1],[2],[3],[],[]]'], raw: ['a'], statement: '' };
  assert.equal(judge(setup, ['[[1], [2], [3], null, null]']).ok, true);
});

test("a function name with a trailing space in LeetCode's data still runs (maximum-69-number)", async () => {
  const { exampleSetup } = await import('../tools/lang-examples.mjs');
  const leetcode = async () => ({ question: { content: '<p>Input: num = 9669</p><p>Output: 9969</p>', exampleTestcaseList: ['9669'],
    metaData: JSON.stringify({ name: 'maximum69Number ', params: [{ name: 'num', type: 'integer' }], return: { type: 'integer' } }) } });
  const setup = await exampleSetup('maximum-69-number', { leetcode });
  assert.equal(setup.meta.name, 'maximum69Number');
});

test("Python keeps the built-in pow(a, b, mod) (number-of-ways-to-reorder-array-to-get-same-bst)", async () => {
  const { execFileSync } = await import('node:child_process');
  const meta = { name: 'f', params: [{ name: 'n', type: 'integer' }], return: { type: 'integer' } };
  const py = programFor('python3', 'class Solution:\n    def f(self, n):\n        return pow(2, n, 1000000007) + int(sqrt(16))', meta, [[10]]);
  assert.equal(execFileSync('python3', ['-c', py]).toString().trim(), '1028');
});

test("a typo in the statement's example can't replace LeetCode's own test input", async () => {
  const { preferStated } = await import('../tools/examples.mjs');
  assert.equal(preferStated([[10], [0], [1]], [[0], [1], [2]]), true);                       // count-primes: values differ
  assert.equal(preferStated([[[1, 2, 3, 4, 5], 5, 3]], [[[5, 3, 6], 5, 2]]), true);           // different arrays: the statement wins
  assert.equal(preferStated([[[['.', '.'], ['.', '.', '.']]]], [[[['.', '.', '.'], ['.', '.', '.']]]]), false);   // typo: an uneven board row
  assert.equal(preferStated(null, [[1]]), false);
});

test('an interrupted AI reply (the Mac slept) is retried later, not counted as a failed try', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../tools/translate-verify.mjs', import.meta.url), 'utf8');
  assert.match(src, /isTransient\(e\) \|\| \/stopped answering/);
});

test('C: parameters are filled by name from LeetCode\'s C starter code; nested lists read right', async () => {
  const { cSignature, cType } = await import('../tools/lang-examples.mjs');
  const sig = cSignature('/** note */\nint** threeSum(int* nums, int numsSize, int* returnSize, int** returnColumnSizes) {\n}', 'threeSum');
  assert.equal(sig.ret, 'int**');
  assert.deepEqual(sig.params.map(p => p.name), ['nums', 'numsSize', 'returnSize', 'returnColumnSizes']);
  assert.equal(cType('list<list<integer>>'), 'integer[][]');
  assert.equal(cType('list<string>'), 'string[]');
  const meta = { name: 'twoSum', params: [{ name: 'nums', type: 'integer[]' }, { name: 'target', type: 'integer' }], return: { type: 'integer[]' } };
  const c = programFor('c', 'int* twoSum(int* nums, int numsSize, int target, int* returnSize) { *returnSize = 0; return nums; }', meta, [[[2, 7], 9]],
    'int* twoSum(int* nums, int numsSize, int target, int* returnSize) {\n}');
  assert.match(c, /twoSum\(a0_0, 2, a0_1, &rs\)/);
});

test('C: a returned list of trees is printed (unique-binary-search-trees-ii)', async () => {
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path'); const { tmpdir } = await import('node:os');
  const meta = { name: 'f', params: [{ name: 'n', type: 'integer' }], return: { type: 'list<TreeNode>' } };
  const code = `struct TreeNode** f(int n, int* returnSize) { struct TreeNode** r = malloc(2 * sizeof(void*)); *returnSize = 2;
    for (int i = 0; i < 2; i++) { r[i] = calloc(1, sizeof(struct TreeNode)); r[i]->val = n + i; } r[1]->left = calloc(1, sizeof(struct TreeNode)); r[1]->left->val = 9; return r; }`;
  const prog = programFor('c', code, meta, [[1]], 'struct TreeNode** f(int n, int* returnSize) {\n}');
  const dir = mkdtempSync(join(tmpdir(), 'lh-c-')); writeFileSync(join(dir, 'a.c'), prog);
  execFileSync('clang', ['-w', '-I', new URL('../tools/c', import.meta.url).pathname, join(dir, 'a.c'), '-o', join(dir, 'a')]);
  assert.equal(execFileSync(join(dir, 'a')).toString().trim(), '[[1],[2,9]]');
});

test('C: uthash is available, as on LeetCode', async () => {
  const { runExamplesLang } = await import('../tools/lang-examples.mjs');
  const code = `struct E { int key; UT_hash_handle hh; };
int* twoSum(int* nums, int numsSize, int target, int* returnSize) { struct E *h = NULL, *e; int* r = malloc(2 * sizeof(int)); *returnSize = 2;
  for (int i = 0; i < numsSize; i++) { int need = target - nums[i]; HASH_FIND_INT(h, &need, e);
    if (e) { for (int j = 0; j < i; j++) if (nums[j] == need) { r[0] = j; r[1] = i; return r; } }
    e = malloc(sizeof *e); e->key = nums[i]; HASH_ADD_INT(h, key, e); } return r; }`;
  const setup = { meta: { name: 'twoSum', params: [{ name: 'nums', type: 'integer[]' }, { name: 'target', type: 'integer' }], return: { type: 'integer[]' } },
    cases: [[[2, 7, 11, 15], 9]], expected: ['[0,1]'], raw: ['x'], statement: '' };
  const r = await runExamplesLang('two-sum', 'c', code, { setup, snippet: 'int* twoSum(int* nums, int numsSize, int target, int* returnSize) {\n}' });
  assert.equal(r.ok, true, JSON.stringify(r));
});
