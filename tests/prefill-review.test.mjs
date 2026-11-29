// The pre-fill's optimality review (tools/prefill-review.mjs) — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReviewPrompt, parseReview, sameComplexity, optimalNote, bigO } from '../tools/prefill-review.mjs';

const problem = { problemNumber: '139', title: 'Word Break', difficulty: 'Medium', description: 'Given s and wordDict…' };
const sol = { code: 'class Solution {};', tc: 'O(n·L)', sc: 'O(n + m)' };

test('the review prompt has the problem, the code, the claimed complexity and asks for JSON only', () => {
  const p = buildReviewPrompt(problem, sol);
  for (const s of ['Word Break', 'Given s and wordDict', 'class Solution {};', 'Claimed time complexity: O(n·L)', 'substring of length L is O(L)', '"optimal"']) assert.ok(p.includes(s), s);
});

test('parseReview: the JSON, also inside a code fence or after thinking; anything else → null', () => {
  const r = parseReview('thinking…\n```json\n{"tc": "O(n · L²)", "sc": "O(n + m)", "optimal": false, "better": "Trie DP — O(n·L) time", "reason": "hashing substrings costs O(L)"}\n```');
  assert.deepEqual(r, { tc: 'O(n · L²)', sc: 'O(n + m)', claimCorrect: true, optimal: false, better: 'Trie DP — O(n·L) time', reason: 'hashing substrings costs O(L)' });
  assert.equal(parseReview('{"tc": "O(n)", "sc": "O(1)", "optimal": true}').optimal, true);
  assert.equal(parseReview('no json here'), null);
  assert.equal(parseReview('{"tc": "n", "sc": "O(1)", "optimal": true}'), null);       // not big-O
  assert.equal(parseReview('{"tc": "O(n)", "sc": "O(1)", "optimal": "yes"}'), null);  // not a boolean
});

test('sameComplexity ignores spacing and the multiplication sign; different powers differ', () => {
  assert.ok(sameComplexity('O(n · L²)', 'O(n*L^2)'));
  assert.ok(sameComplexity('O(amount × n)', 'O(amount n)'));
  assert.ok(!sameComplexity('O(n·L)', 'O(n·L²)'));
});

test('the retry note names the better approach and asks for everything to match it', () => {
  const n = optimalNote({ reason: 'hashing costs O(L).', better: 'Trie DP — O(n·L) time' });
  assert.match(n, /Trie DP/);
  assert.match(n, /hints, approach, code, time and space complexity/);
});

test('only the big-O is kept; claimCorrect false is read', () => {
  assert.equal(bigO('O(n * amount) where n = coins.size()'), 'O(n * amount)');
  assert.equal(bigO('O(log(min(m, n)))'), 'O(log(min(m, n)))');
  assert.equal(bigO('n squared'), '');
  const r = parseReview('{"tc": "O(n * amount) where n = coins", "sc": "O(amount)", "claimCorrect": false, "optimal": true}');
  assert.equal(r.tc, 'O(n * amount)');
  assert.equal(r.claimCorrect, false);
});

test('the review follows editorial conventions: hash O(1) average, no O(1) from constraint bounds, time before space', () => {
  const p = buildReviewPrompt(problem, sol);
  assert.match(p, /O\(1\) on average/);
  assert.match(p, /bounded by the constraints/);
  assert.match(p, /Trading more time for less space is never "better"/);
  assert.match(p, /floating-point closed form/);
});
