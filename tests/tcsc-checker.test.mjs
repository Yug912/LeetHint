// The TC/SC checker (compareComplexity): the same answer typed differently is accepted,
// a different complexity is rejected — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareComplexity as same } from '../api/ai.js';

test('equivalent ways of typing the same complexity match', () => {
  for (const [a, b] of [
    ['O(n log n)', 'nlogn'], ['O(n log n)', 'O(N log(N))'], ['O(n^2)', 'O(n²)'], ['O(n²)', 'n*n'],
    ['O(m·n)', 'O(n*m)'], ['O(m·n)', 'mn'], ['O(n + m)', 'O(m+n)'], ['O(1)', 'constant'], ['O(n)', 'linear'],
    ['O(n^2 + n)', 'O(n^2)'], ['O(log n)', 'O(log2 n)'], ['O(sqrt(n))', 'O(√n)'], ['O(2^n)', 'O(2ⁿ)'],
    ['O((n + max_days) log n)', 'O((n + max_days) log(n))'], ['O(n·maxValue)', 'O(maxValue * n)'],
    ['O(n log V)', 'O(nlogV)'], ['O(E·L·log E)', 'O(E·L·logE)'],
    ['O(n^2 \\log M)', 'O(n^2 log(M))'], ['O((m·n + k)·α(m·n))', 'O((n·m + k)·α(n·m))'], ['O(m·C(n,k))', 'O(C(n, k)·m)'],
    ['O(n L)', 'O(nL)'], ['O(n^2 \\log M)', 'O(n^2\\logM)'], ['O(|s| + log t)', 'O(|s| + log(t))']
  ]) assert.ok(same(a, b), `${a} should match ${b}`);
});

test('different complexities do not match', () => {
  for (const [a, b] of [
    ['O(n log n)', 'O(n)'], ['O(n^2)', 'O(n)'], ['O(m·n)', 'O(n)'], ['O(n + m)', 'O(n·m)'], ['O(1)', 'O(n)'],
    ['O(2^n)', 'O(n^2)'], ['O(n + max_days)', 'O(n)'], ['O(n·α(n))', 'O(n^2)'], ['O(n·maxValue)', 'O(n^2)'], ['O(log n)', 'O(1)']
  ]) assert.ok(!same(a, b), `${a} should NOT match ${b}`);
});
