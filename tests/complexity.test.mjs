// TLE warning (B13) — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBound, maxConstraint, loopDepth, exponentialRecursion, estimateCost, tleWarning, prettyBound } from '../shared/complexity.js';

test('bounds parse in every way LeetCode writes them', () => {
  assert.equal(parseBound('10^5'), 1e5);
  assert.equal(parseBound('2 * 10^4'), 2e4);
  assert.equal(parseBound('5 x 10^4'), 5e4);
  assert.equal(parseBound('1e5'), 1e5);
  assert.equal(parseBound('10⁵'), 1e5);
  assert.equal(parseBound('100000'), 1e5);
  assert.equal(prettyBound(2e4), '2 × 10^4');
  assert.equal(prettyBound(1e5), '10^5');
});

test('the largest SIZE bound is found; value bounds are ignored', () => {
  const s = `Constraints:\n\n- 2 <= nums.length <= 10^4\n- -10^9 <= nums[i] <= 10^9\n- -10^9 <= target <= 10^9`;
  assert.equal(maxConstraint(s).bound, 1e4);
  assert.equal(maxConstraint('1 <= n <= 2 * 10^5\n1 <= k <= n').bound, 2e5);
  assert.equal(maxConstraint('m == grid.length\nn == grid[i].length\n1 <= m, n <= 300').bound, 300);
  assert.equal(maxConstraint('The number of nodes in the tree is in the range [0, 100].'), null);
  assert.equal(maxConstraint('no constraints here'), null);
});

test('C++: nesting depth, single-statement loops and sort', () => {
  const cpp = `class Solution { public:
    vector<int> twoSum(vector<int>& nums, int target) {
      for (int i = 0; i < nums.size(); i++) {
        for (int j = i + 1; j < nums.size(); j++) {
          if (nums[i] + nums[j] == target) return {i, j};   // for (fake) in a comment
        }
      }
      return {};
    } };`;
  assert.equal(loopDepth(cpp, 'cpp'), 2);
  assert.equal(loopDepth('for (int i=0;i<n;i++) for (int j=0;j<n;j++) s += a[i]*a[j];', 'cpp'), 2);
  assert.equal(loopDepth('for (int i=0;i<n;i++) s += a[i];\nfor (int j=0;j<n;j++) t += a[j];', 'cpp'), 1);
  assert.equal(loopDepth('while (l < r) { int m = (l + r) / 2; if (a[m] < x) l = m + 1; else r = m; }', 'cpp'), 1);
  assert.equal(estimateCost('sort(a.begin(), a.end()); for (int i=0;i<n;i++) {}', 'cpp').label, 'O(n log n)');
  assert.equal(loopDepth('string s = "for (;;) {"; int x = 0;', 'cpp'), 0);
});

test('Java and JavaScript loops', () => {
  const java = `class Solution { public int f(int[] a) { int c = 0;
    for (int x : a) { for (int y : a) { while (y > 0) { y--; c++; } } } return c; } }`;
  assert.equal(loopDepth(java, 'java'), 3);
  const js = `var f = function(a) { let c = 0; a.forEach(x => { for (const y of a) c += x * y; }); return c; };`;
  assert.equal(loopDepth(js, 'javascript'), 2);
  assert.equal(loopDepth('for (let i = 0; i < n; i++) { total += a[i]; }', 'javascript'), 1);
});

test('Python: indentation and comprehensions', () => {
  const py = `class Solution:
    def twoSum(self, nums, target):
        for i in range(len(nums)):
            for j in range(i + 1, len(nums)):
                if nums[i] + nums[j] == target:
                    return [i, j]
        # for x in comment
        return []`;
  assert.equal(loopDepth(py, 'python3'), 2);
  assert.equal(loopDepth('def f(a):\n    return sum(x*y for x in a for y in a)', 'python3'), 2);
  assert.equal(loopDepth('def f(a):\n    for x in a:\n        pass\n    for y in a:\n        pass', 'python3'), 1);
  assert.equal(estimateCost('def f(a):\n    a.sort()\n    return a[0]', 'python3').label, 'O(n log n)');
});

test('two self-calls without a memo = possibly exponential', () => {
  assert.equal(exponentialRecursion('int fib(int n) { if (n < 2) return n; return fib(n-1) + fib(n-2); }', 'cpp'), true);
  assert.equal(exponentialRecursion('int fib(int n, vector<int>& memo) { return fib(n-1, memo) + fib(n-2, memo); }', 'cpp'), false);
  assert.equal(exponentialRecursion('def go(i):\n    return go(i+1) + go(i+2)', 'python3'), true);
});

test('the warning: only when it would exceed ~10^8 operations', () => {
  const statement = 'Constraints:\n2 <= nums.length <= 10^5';
  const w = tleWarning(statement, 'for (int i=0;i<n;i++) { for (int j=0;j<n;j++) {} }', 'cpp');
  assert.equal(w.message, 'Your nested loops look like O(n²). With n up to 10^5 this may time out; aim for about O(n log n).');
  assert.equal(tleWarning('1 <= n <= 1000', 'for (int i=0;i<n;i++) { for (int j=0;j<n;j++) {} }', 'cpp'), null);
  assert.equal(tleWarning(statement, 'for (int i=0;i<n;i++) {}', 'cpp'), null);
  assert.match(tleWarning('1 <= n <= 45', 'int fib(int n) { return fib(n-1) + fib(n-2); }', 'cpp').message, /O\(2ⁿ\)/);
});

import { loopCost } from '../shared/complexity.js';
const big = 'Constraints:\n1 <= n <= 10^5';
const label = (code, lang = 'cpp') => estimateCost(code, lang).label;

test('C++: nested loops that are NOT O(n²) get the right cost and no warning', () => {
  // binary search inside a loop
  const bs = `for (int i = 0; i < n; i++) { int lo = 0, hi = n; while (lo < hi) { int mid = (lo + hi) / 2; if (a[mid] < a[i]) lo = mid + 1; else hi = mid; } }`;
  assert.equal(label(bs), 'O(n log n)');
  assert.equal(tleWarning(big, bs), null);
  // halving and doubling
  assert.equal(label('for (int i = 0; i < n; i++) for (int j = n; j > 0; j /= 2) s++;'), 'O(n log n)');
  assert.equal(label('for (int i = 0; i < n; i++) { for (int j = 1; j < n; j <<= 1) s++; }'), 'O(n log n)');
  // harmonic: j += i
  assert.equal(label('for (int i = 1; i <= n; i++) for (int j = i; j <= n; j += i) cnt[j]++;'), 'O(n log n)');
  // sliding window: the left pointer never resets
  const sw = `int l = 0; for (int r = 0; r < n; r++) { cnt[s[r]]++; while (cnt[s[r]] > 1) { cnt[s[l]]--; l++; } best = max(best, r - l + 1); }`;
  assert.equal(label(sw), 'O(n)');
  assert.equal(tleWarning(big, sw), null);
  // BFS: neighbours of a queue being drained
  const bfs = `queue<int> q; q.push(0); while (!q.empty()) { int u = q.front(); q.pop(); for (int v : adj[u]) if (!seen[v]) { seen[v] = 1; q.push(v); } }`;
  assert.equal(label(bfs), 'O(n)');
  // fixed small ranges: 26 letters, 32 bits
  assert.equal(label('for (int i = 0; i < n; i++) for (int c = 0; c < 26; c++) f[i][c] = 0;'), 'O(n)');
  assert.equal(label('for (int i = 0; i < n; i++) for (int b = 31; b >= 0; b--) x ^= (a[i] >> b) & 1;'), 'O(n)');
  assert.equal(label("for (int i = 0; i < n; i++) for (char c = 'a'; c <= 'z'; c++) g[c]++;"), 'O(n)');
  // sqrt
  assert.equal(label('for (int i = 0; i < n; i++) for (int d = 1; d * d <= a[i]; d++) s++;'), 'O(n√n)');
});

test('real O(n²) and O(n³) code is still flagged', () => {
  const sq = 'for (int i = 0; i < n; i++) { for (int j = i + 1; j < n; j++) { if (a[i] + a[j] == t) c++; } }';
  assert.equal(label(sq), 'O(n²)');
  assert.match(tleWarning(big, sq).message, /O\(n²\)/);
  assert.equal(label('for (int i=0;i<n;i++) for (int j=0;j<n;j++) for (int k=0;k<n;k++) s++;'), 'O(n³)');
  // an inner pointer that is RESET each outer iteration is a real n²
  assert.equal(label('for (int i = 0; i < n; i++) { int j = i; while (j < n) { j++; } }'), 'O(n²)');
  assert.equal(label('for (int i = 0; i < n; i++) { j = 0; while (j < n) { j++; } }'), 'O(n²)');
});

test('Python, Java and JavaScript patterns', () => {
  const pyBs = 'def f(a):\n    for x in a:\n        lo, hi = 0, len(a)\n        while lo < hi:\n            mid = (lo + hi) // 2\n            if a[mid] < x: lo = mid + 1\n            else: hi = mid\n';
  assert.equal(label(pyBs, 'python3'), 'O(n log n)');
  const pySw = 'def f(s):\n    l = 0\n    for r in range(len(s)):\n        while s[r] in seen:\n            seen.remove(s[l])\n            l += 1\n        seen.add(s[r])\n';
  assert.equal(label(pySw, 'python3'), 'O(n)');
  assert.equal(label('def f(n):\n    for i in range(1, n + 1):\n        for j in range(i, n + 1, i):\n            c[j] += 1\n', 'python3'), 'O(n log n)');
  assert.equal(label('def f(a):\n    for x in a:\n        for c in range(26):\n            pass\n', 'python3'), 'O(n)');
  assert.equal(label('def f(a):\n    for x in a:\n        for y in a:\n            pass\n', 'python3'), 'O(n²)');
  assert.equal(label('def f(g):\n    q = deque([0])\n    while q:\n        u = q.popleft()\n        for v in g[u]:\n            q.append(v)\n', 'python3'), 'O(n)');
  const java = 'for (int i = 0; i < n; i++) { int lo = 0, hi = n - 1; while (lo <= hi) { int mid = lo + (hi - lo) / 2; if (a[mid] < x) lo = mid + 1; else hi = mid - 1; } }';
  assert.equal(label(java, 'java'), 'O(n log n)');
  assert.equal(label('for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) { s += a[i] * a[j]; } }', 'javascript'), 'O(n²)');
  assert.deepEqual(loopCost('for (int i=0;i<n;i++) {}'), { power: 1, logs: 0 });
});
