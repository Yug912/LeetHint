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
  assert.equal(maxConstraint('The number of nodes in the tree is in the range [0, 100].').bound, 100);
  assert.equal(maxConstraint('The number of nodes in the tree is in the range [1, 10^4].').bound, 1e4);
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

test('value limits are not the input size (k <= 10^9 next to nums.length <= 10^5)', () => {
  assert.equal(maxConstraint('1 <= nums.length <= 10^5\n0 <= k <= 10^9').bound, 1e5);
  assert.equal(maxConstraint('n == nums.length\n1 <= n <= 10^4\n1 <= k <= 10^9').bound, 1e4);
  assert.equal(maxConstraint('1 <= n <= 10^5\n1 <= k <= 10^9').bound, 1e5);
});

test('tree walks, grid DFS and merge sort are not O(2^n); fib and backtracking are', () => {
  const tree = 'void go(TreeNode* r, vector<int>& v) { if (!r) return; go(r->left, v); v.push_back(r->val); go(r->right, v); }';
  assert.equal(exponentialRecursion(tree, 'cpp'), false);
  assert.equal(exponentialRecursion('def go(node):\n    if not node: return 0\n    return 1 + max(go(node.left), go(node.right))', 'python3'), false);
  const grid = `void dfs(vector<vector<char>>& g, int i, int j) { if (i < 0 || g[i][j] != '1') return; g[i][j] = '0';
    dfs(g, i + 1, j); dfs(g, i - 1, j); dfs(g, i, j + 1); dfs(g, i, j - 1); }`;
  assert.equal(exponentialRecursion(grid, 'cpp'), false);
  const merge = 'void ms(vector<int>& a, int l, int r) { if (r <= l) return; int m = (l + r) / 2; ms(a, l, m); ms(a, m + 1, r); inplace_merge(a.begin() + l, a.begin() + m + 1, a.begin() + r + 1); }';
  assert.equal(estimateCost(merge, 'cpp').label, 'O(n log n)');
  assert.equal(tleWarning('1 <= nums.length <= 5 * 10^4', merge, 'cpp'), null);
  const back = 'void bt(vector<int>& a, int i) { for (int j = 0; j < a.size(); j++) { if (used[j]) continue; used[j] = true; bt(a, i + 1); used[j] = false; bt(a, i); } }';
  assert.equal(exponentialRecursion(back, 'cpp'), true);
});

test('a loop that calls a looping helper is nested work', () => {
  const cpp = `class Solution { int cnt(vector<int>& a, int x) { int c = 0; for (int v : a) if (v == x) c++; return c; }
    public: int f(vector<int>& a) { int r = 0; for (int i = 0; i < a.size(); i++) r = max(r, cnt(a, a[i])); return r; } };`;
  assert.equal(estimateCost(cpp, 'cpp').label, 'O(n²)');
  const py = 'class Solution:\n    def cnt(self, a, x):\n        return sum(1 for v in a if v == x)\n    def f(self, a):\n        best = 0\n        for x in a:\n            best = max(best, self.cnt(a, x))\n        return best';
  assert.equal(estimateCost(py, 'python3').label, 'O(n²)');
  // a helper with no loops (or a recursive DFS) adds nothing
  assert.equal(estimateCost('int sq(int x) { return x * x; } int f(vector<int>& a) { int s = 0; for (int v : a) s += sq(v); return s; }', 'cpp').label, 'O(n)');
});

test('recursion: one call per loop choice branches; building a tree does not', () => {
  const jump = 'int go(vector<int>& a, int i) { if (i >= a.size() - 1) return 0; int best = 1e9; for (int j = 1; j <= a[i]; j++) best = min(best, 1 + go(a, i + j)); return best; }';
  assert.equal(exponentialRecursion(jump, 'cpp'), true);
  const graph = 'void dfs(int u) { vis[u] = true; for (int v : adj[u]) if (!vis[v]) dfs(v); }';
  assert.equal(exponentialRecursion(graph, 'cpp'), false);
  const build = 'TreeNode* de(vector<string>& t, int& i) { if (t[i] == "#") { i++; return nullptr; } TreeNode* n = new TreeNode(stoi(t[i++])); n->left = de(t, i); n->right = de(t, i); return n; }';
  assert.equal(exponentialRecursion(build, 'cpp'), false);
});

test('amortised loops: monotonic stack, duplicate skips, BFS from every cell, directions, buckets', () => {
  const big = '1 <= nums.length <= 10^5';
  const stack = 'for (int i = 0; i < n; i++) { while (!st.empty() && a[st.top()] < a[i]) { r[st.top()] = i; st.pop(); } st.push(i); }';
  assert.equal(tleWarning(big, stack, 'cpp'), null);
  const js = 'for (let i = 0; i <= n; i++) { while (st.length > 0 && h[st[st.length - 1]] > x) { st.pop(); } st.push(i); }';
  assert.equal(tleWarning(big, js, 'javascript'), null);
  const py = 'def f(a):\n    st = []\n    for x in a:\n        while st and st[-1] < x:\n            st.pop()\n        st.append(x)';
  assert.equal(tleWarning(big, py, 'python3'), null);
  const three = `sort(a.begin(), a.end()); for (int i = 0; i < n; i++) { int l = i + 1, r = n - 1;
    while (l < r) { long long s = (long long)a[i] + a[l] + a[r]; if (s == 0) { while (l < r && a[l] == a[l + 1]) l++; while (l < r && a[r] == a[r - 1]) r--; l++; r--; } else if (s < 0) l++; else r--; } }`;
  assert.equal(estimateCost(three, 'cpp').label, 'O(n²)');
  const islands = `for (int i = 0; i < m; i++) for (int j = 0; j < n; j++) if (g[i][j] == '1') { g[i][j] = '0'; q.push({i, j});
    while (!q.empty()) { auto [x, y] = q.front(); q.pop(); for (auto& d : dirs) { int a = x + d[0], b = y + d[1]; if (ok(a, b)) { g[a][b] = '0'; q.push({a, b}); } } } }`;
  assert.equal(estimateCost(islands, 'cpp').label, 'O(n²)');
  const bucket = 'for (int i = n; i >= 0; i--) { for (int v : bucket[i]) res.push_back(v); }';
  assert.equal(estimateCost(bucket, 'cpp').label, 'O(n)');
  // a real O(n²) is still O(n²)
  assert.ok(tleWarning(big, 'for (int i = 0; i < n; i++) { int j = i; while (j < n) { s += a[j]; j++; } }', 'cpp'));
});

test('a loop counting DOWN to 0 is over the input, not a constant', () => {
  assert.equal(estimateCost('for (int i = n - 1; i >= 0; i--) { for (int j = i; j >= 0; j--) s += a[j]; }', 'cpp').label, 'O(n²)');
  assert.equal(estimateCost('for (int b = 31; b >= 0; b--) { c += (x >> b) & 1; }', 'cpp').label, 'O(1)');
});

test('backtracking capped by a small target is not warned; the same on a big amount is', () => {
  const bt = 'void go(vector<int>& c, int i, int target) { if (target == 0) { res.push_back(cur); return; } for (int j = i; j < c.size(); j++) { if (c[j] > target) break; cur.push_back(c[j]); go(c, j, target - c[j]); cur.pop_back(); } }';
  assert.equal(tleWarning('1 <= candidates.length <= 30\n1 <= target <= 40', bt, 'cpp'), null);
  const coins = 'int go(vector<int>& c, int amount) { if (amount == 0) return 0; int best = 1e9; for (int x : c) if (x <= amount) best = min(best, 1 + go(c, amount - x)); return best; }';
  assert.match(tleWarning('1 <= coins.length <= 12\n0 <= amount <= 10^4', coins, 'cpp').message, /O\(2ⁿ\)/);
});

test('the AI speed prompt carries the code, its language and the constraints; the reply parses', async () => {
  const { buildPrompt, parseSpeedReply } = await import('../shared/prompts.js');
  const p = buildPrompt('speed', { slug: 'two-sum', title: 'Two Sum', description: 'Constraints:\n2 <= nums.length <= 10^4' }, 'def f(a):\n    pass', { codeLanguage: 'python3' });
  assert.match(p, /THE USER'S CODE \(python3\)/);
  assert.match(p, /nums\.length <= 10\^4/);
  assert.match(p, /def f\(a\)/);
  assert.match(buildPrompt('speed', { slug: 'x', description: '' }, 'x', { codeLanguage: 'evil' }), /\(cpp\)/);
  assert.deepEqual(parseSpeedReply('---TIME---\nO(n^2)\n---OPS---\nabout 10^10\n---FITS---\nNo\n---WHY---\nThe double loop.\n---TARGET---\nO(n)\n---END---'),
    { time: 'O(n^2)', ops: 'about 10^10', fits: 'no', why: 'The double loop.', target: 'O(n)' });
  assert.equal(parseSpeedReply('nonsense'), null);
});

test('the speed reply: the format wording copied into TARGET is dropped', async () => {
  const { parseSpeedReply } = await import('../shared/prompts.js');
  const r = parseSpeedReply('---TIME---\nO(n²)\n---OPS---\n5·10^7\n---FITS---\nyes\n---WHY---\nOk.\n---TARGET---\nO(n) needed to be safe (or "already fine")\n---END---');
  assert.equal(r.target, 'O(n)');
});

test('binary lifting, small countdowns and per-node child lists are not factors of n', () => {
  const lift = 'int LOG = 1; while ((1LL << LOG) <= k) LOG++; for (int i = 1; i < LOG; i++) { for (int x = 0; x < n; x++) up[i][x] = up[i-1][up[i-1][x]]; }';
  assert.equal(estimateCost(lift, 'cpp').label, 'O(n log n)');
  assert.equal(estimateCost('for (int i = 0; i < n; i++) { for (int v = 50; v >= 1; v--) c += f[v]; }', 'cpp').label, 'O(n)');
  assert.equal(estimateCost('for (int i = 0; i < n; i++) { int u = order[i]; for (int v : children[u]) sz[u] += sz[v]; }', 'cpp').label, 'O(n)');
  assert.equal(estimateCost('def f(n, order, children):\n    for u in order:\n        for v in children[u]:\n            s += 1', 'python3').label, 'O(n)');
  // still O(n²): a countdown over the input, and a loop over the whole array
  assert.equal(estimateCost('for (int i = 0; i < n; i++) { for (int j = n - 1; j >= 1; j--) s += a[j]; }', 'cpp').label, 'O(n²)');
});

test('the automatic warning speaks only when far over the limit', async () => {
  const { AUTO_MIN_OPS } = await import('../shared/complexity.js');
  const st = '1 <= nums.length <= 10^5';
  const n2 = 'for (int i = 0; i < n; i++) { for (int j = 0; j < n; j++) s += a[j]; }';           // 10^10: the button's AI check decides
  const n3 = 'for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) for (int k = 0; k < n; k++) s++;';   // 10^15
  assert.ok(tleWarning(st, n2, 'cpp'));
  assert.equal(tleWarning(st, n2, 'cpp', { minOps: AUTO_MIN_OPS }), null);
  assert.ok(tleWarning(st, n3, 'cpp', { minOps: AUTO_MIN_OPS }));
});

// Walking a list of lists (beforeItems[i], adj[x] in Kahn's queue) visits each entry once in total — not n × n
test('jagged lists and Kahn\'s topological sort are linear in the input', () => {
  const kahn = `vector<int> topo(vector<vector<int>>& adj, vector<int> indeg){ queue<int> q; vector<int> ans;
    while(!q.empty()){ int x=q.front(); q.pop(); ans.push_back(x);
      for(int i=0;i<adj[x].size();i++){ if(--indeg[adj[x][i]]==0) q.push(adj[x][i]); } } return ans; }
    void build(vector<vector<int>>& before, vector<vector<int>>& adj){
      for(int i=0;i<before.size();i++) for(int j=0;j<before[i].size();j++) adj[before[i][j]].push_back(i); }`;
  assert.equal(loopCost(kahn, 'cpp').power, 1);
  assert.equal(loopCost(`class S { void f(List<List<Integer>> adj, int[][] b){ while(!q.isEmpty()){ int x=q.poll(); for(int i=0;i<adj.get(x).size();i++) q.add(i); } for(int i=0;i<b.length;i++) for(int j=0;j<b[i].length;j++) c++; } }`, 'java').power, 1);
  assert.equal(loopCost(`class Solution:
    def f(self, before):
        for i in range(len(before)):
            for j in range(len(before[i])):
                adj[before[i][j]].append(i)`, 'python3').power, 1);
  // a real double loop over the same array is still n²
  assert.equal(loopCost(`int f(vector<int>& a){ int c=0; for(int i=0;i<a.size();i++) for(int j=0;j<a[i % 2].size();j++) c++; for(int i=0;i<a.size();i++) for(int j=0;j<a.size();j++) c+=a[i]^a[j]; return c; }`, 'cpp').power, 2);
});
