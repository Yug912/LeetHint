// Feature 6: learn from confirmed wrong hints — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyFailure, promptRules, testFocus, similarProblems, typeCounts, summary, RULE_AFTER, TYPES } from '../tools/lessons.mjs';

test('a confirmed failure gets the right type', () => {
  assert.equal(classifyFailure({ why: 'not optimal (glm): O(n log n) exists' }), 'not-optimal');
  assert.equal(classifyFailure({ why: 'max case', tle: true }), 'tle');
  assert.equal(classifyFailure({ why: 'runtime error: signed integer overflow: 2147483647 + 1' }), 'overflow');
  assert.equal(classifyFailure({ why: 'AddressSanitizer: heap-buffer-overflow' }), 'crash');
  assert.equal(classifyFailure({ why: 'Mismatch: cand=1, ref=0, nums = []' }), 'edge-empty');
  assert.equal(classifyFailure({ why: 'Mismatch: cand=2, ref=1', note: 'Input: nums = [5]\nExpected: 5' }), 'edge-single');
  assert.equal(classifyFailure({ why: 'Mismatch: cand=3, ref=4', note: 'Input: nums = [1,2,3]' }), 'wrong-answer');
  assert.equal(classifyFailure({ why: '', reason: 'wrong_hint' }), 'hint');
  for (const t of ['overflow', 'tle', 'crash', 'edge-empty', 'edge-single', 'wrong-answer']) assert.ok(TYPES[t].rule && TYPES[t].test);
});

test('a type becomes a prompt rule only after enough confirmed cases; tests cover it from the first', () => {
  const one = [{ slug: 'a', type: 'overflow' }];
  assert.equal(promptRules(one), '');
  assert.match(testFocus(one), /MAXIMUM the constraints allow/);
  const many = Array.from({ length: RULE_AFTER }, (_, i) => ({ slug: `p${i}`, type: 'overflow' })).concat([{ slug: 'x', type: 'tle' }]);
  assert.match(promptRules(many), /long long/);
  assert.doesNotMatch(promptRules(many), /LARGEST constraints/);   // tle seen once only
  assert.deepEqual(typeCounts(many), { overflow: RULE_AFTER, tle: 1 });
  assert.equal(testFocus([]), '');
});

test('similar problems = same pattern family, closest wording first, never itself', () => {
  const files = [
    { slug: 'two-sum', pattern: 'Hash-Map Complement Search', topicTags: [] },
    { slug: 'b', pattern: 'Hash map counting', topicTags: [] },
    { slug: 'a', pattern: 'Hash map complement lookup', topicTags: [] },
    { slug: 'c', pattern: 'Sliding window', topicTags: [] }
  ];
  assert.deepEqual(similarProblems(files[0], files), ['a', 'b']);
  assert.deepEqual(similarProblems({ slug: 'z', pattern: 'something odd' }, files), []);
});

test('the pipeline uses the lessons: stress tests, prompt, confirmed reports, re-check queue', () => {
  const strict = readFileSync(new URL('../tools/strict-check.mjs', import.meta.url), 'utf8');
  assert.match(strict, /lessonFocus: testFocus\(loadLessons\(\)\)/);
  assert.match(strict, /recordLesson\(\{ slug, why: r\.why/);
  assert.match(strict, /recordRecheckOutcome\(slug, r, recheck\[slug\], log\)/);
  assert.match(strict, /queueSimilar: false/);   // a re-check never queues more
  const prefill = readFileSync(new URL('../tools/prefill.mjs', import.meta.url), 'utf8');
  assert.match(prefill, /promptRules\(loadLessons\(\)\)/);
  assert.match(summary([], {}), /No confirmed wrong hints yet/);
});
