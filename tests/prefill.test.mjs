// Pre-fill helpers (A4): statement text and the local compile check — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { htmlToText } from '../shared/html-text.js';
import { compileError } from '../tools/prefill.mjs';

test('statement HTML → text keeps exponents and decodes entities like content.js', () => {
  const html = '<p>Given <code>nums</code>&nbsp;and <code>target</code>.</p><ul><li><code>2 &lt;= nums.length &lt;= 10<sup>4</sup></code></li><li>x<sub>i</sub> &amp; y</li></ul>';
  assert.equal(htmlToText(html), 'Given nums and target.\n\n- 2 <= nums.length <= 10^4\n- x_i & y');
});

let haveCompiler = true;
try { execFileSync(process.env.CXX || 'clang++', ['--version'], { stdio: 'ignore' }); } catch { haveCompiler = false; }

test('compile check: good code passes with LeetCode\'s prelude, broken code reports the error', { skip: !haveCompiler && 'no C++ compiler' }, () => {
  const good = `class Solution {
public:
    vector<int> twoSum(vector<int>& nums, int target) {
        unordered_map<int, int> seen;
        for (int i = 0; i < (int)nums.size(); i++) {
            auto it = seen.find(target - nums[i]);
            if (it != seen.end()) return {it->second, i};
            seen[nums[i]] = i;
        }
        return {};
    }
    ListNode* id(ListNode* h) { return h; }
    TreeNode* t(TreeNode* r) { return r; }
};`;
  assert.equal(compileError(good), '');
  const bad = 'class Solution { public: int f(vector<int>& a) { return undefinedThing + a.size(); } };';
  assert.match(compileError(bad), /undefinedThing/);
});

test("a problem's own Node (Quad Tree) is what the solution compiles against — like on LeetCode", { skip: !haveCompiler && 'no C++ compiler' }, async () => {
  const { providedNode } = await import('../tools/prefill.mjs');
  const snippet = '/*\n// Definition for a QuadTree node.\nclass Node {\npublic:\n    bool val;\n    bool isLeaf;\n    Node* topLeft;\n    Node* topRight;\n    Node* bottomLeft;\n    Node* bottomRight;\n    Node() { val = false; isLeaf = false; topLeft = topRight = bottomLeft = bottomRight = NULL; }\n    Node(bool _val, bool _isLeaf) { val = _val; isLeaf = _isLeaf; topLeft = topRight = bottomLeft = bottomRight = NULL; }\n};\n*/\n\nclass Solution {\npublic:\n    Node* construct(vector<vector<int>>& grid) {\n        \n    }\n};';
  assert.match(providedNode(snippet), /^class Node \{[\s\S]*isLeaf[\s\S]*\};$/);
  const uses = 'class Solution { public: Node* construct(vector<vector<int>>& g) { Node* n = new Node(true, true); n->topLeft = nullptr; return n; } };';
  assert.equal(compileError(uses, 'qt-ok', snippet), '');                       // uses LeetCode's Node: compiles
  assert.match(compileError('class Node { public: int x; };\n' + uses, 'qt-redef', snippet), /redefinition of 'Node'/);   // redefining it fails, as on LeetCode
  assert.equal(compileError('class Solution { public: Node* f(Node* n) { return n->next; } };', 'plain-node'), '');   // other problems: the general Node
});
