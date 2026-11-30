// The strict check's pure parts (tools/strict-check.mjs) — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { pickModels, MODELS, authorFamily, assemble, MARKER, stubFrom, mutants, runJudge } from '../tools/strict-check.mjs';

test('testers are of two families, never the author\'s', () => {
  const { judges, reviewer } = pickModels('zhipu');
  assert.equal(judges.length, 2);
  assert.notEqual(MODELS[judges[0]].family, MODELS[judges[1]].family);
  assert.ok(judges.every(j => MODELS[j].family !== 'zhipu'));
  assert.notEqual(MODELS[reviewer].family, 'zhipu');
  const noGroq = pickModels('zhipu', new Set(['groq:openai/gpt-oss-120b']));
  assert.ok(!noGroq.judges.includes('groq:openai/gpt-oss-120b') && noGroq.judges.length === 2);
  assert.equal(authorFamily({ generatedAt: '2026-11-28' }), 'zhipu');
  assert.equal(authorFamily({ generatedAt: '2026-11-20' }), 'openai');
});

test('a dummy solution from the starter code, and mutated solutions', () => {
  const stub = stubFrom('class Solution {\npublic:\n    int f(vector<int>& a) {\n        \n    }\n    void g() {\n    }\n};');
  assert.match(stub, /int f\(vector<int>& a\) \{ return AnyDefault\(\); \}/);
  assert.match(stub, /void g\(\) \{\}/);
  const ms = mutants('if (a < b && c == d) x = y + 1;');
  assert.ok(ms.length >= 3 && ms.every(m => m !== 'if (a < b && c == d) x = y + 1;'));
  assert.throws(() => assemble('no marker', ''), /marker/);
  assert.match(assemble(`int z;\n${MARKER}\nnamespace ref {}`, 'class Solution {};'), /namespace cand \{\nclass Solution \{\};\n\}/);
});

let cxx = true;
try { execFileSync('clang++', ['--version'], { stdio: 'ignore' }); } catch { cxx = false; }
const JUDGE = `${MARKER}
namespace ref { class Solution { public: int add(int a, int b) { return a + b; } }; }
struct Case { int a, b; };
Case makeCase(mt19937& rng, bool big) { uniform_int_distribution<int> d(-5, 5); return { d(rng), d(rng) }; }
bool check(const Case& c, string& why) { int x = cand::Solution().add(c.a, c.b), y = ref::Solution().add(c.a, c.b); if (x != y) { why = to_string(c.a) + "+" + to_string(c.b) + ": expected " + to_string(y) + ", got " + to_string(x); return false; } return true; }
void runBig(const Case& c) { cand::Solution().add(c.a, c.b); }`;

test('a stress test passes a right solution and catches a wrong one', { skip: !cxx && 'no clang++', timeout: 300000 }, async () => {
  assert.equal((await runJudge(JUDGE, 'class Solution { public: int add(int a, int b) { return a + b; } };', 't-good')).ok, true);
  const bad = await runJudge(JUDGE, 'class Solution { public: int add(int a, int b) { return a > 3 ? a : a + b; } };', 't-bad');
  assert.equal(bad.ok, false);
  assert.match(bad.why, /expected/);
});

test('a test that misses a mutant another test catches is weak; harmless mutants are not held against it', async () => {
  const { missesWhatOtherCatches } = await import('../tools/strict-check.mjs');
  assert.equal(missesWhatOtherCatches([false, false, null], [true, false, null]), true);
  assert.equal(missesWhatOtherCatches([false, false], [false, false]), false);   // nobody catches them: harmless
  assert.equal(missesWhatOtherCatches([true, false], [true, true]), false);      // catches some: fine
});

test('the API LeetCode provides is removed from the solution, the solution itself stays', async () => {
  const { stripProvided } = await import('../tools/strict-check.mjs');
  const a = stripProvided('// The API isBadVersion is defined for you.\nbool isBadVersion(int version);\n\nclass Solution {\npublic:\n    int f(int n) { return isBadVersion(n); }\n};');
  assert.doesNotMatch(a, /^bool isBadVersion\(int version\);$/m);
  assert.match(a, /return isBadVersion\(n\);/);
  const b = stripProvided('class MountainArray {\npublic:\n    int get(int index);\n    int length();\n};\n\nclass Solution {\npublic:\n    int g(MountainArray &m) { return m.length(); }\n};');
  assert.doesNotMatch(b, /class MountainArray/);
  assert.match(b, /class Solution/);
  const c = stripProvided('struct Node2 { int val; Node2* next; };\nint helper(int x);\nint helper(int x) { return x; }\nclass Solution { public: int h(); };');
  assert.match(c, /struct Node2 \{ int val; Node2\* next; \};/);   // has data members: kept
  assert.match(c, /int helper\(int x\) \{ return x; \}/);
});

test("the solution's copy of a type the test defines (LeetCode's Employee) is removed", async () => {
  const { stripProvided, definedTypes } = await import('../tools/strict-check.mjs');
  const judge = `class Employee {\npublic:\n  int id; int importance; vector<int> subordinates;\n};\n${MARKER}\nnamespace ref {}`;
  assert.deepEqual(definedTypes(judge), ['Employee']);
  const code = '/*\nclass Employee {\n};\n*/\n\nclass Employee {\npublic:\n    int id;\n    int importance;\n    vector<int> subordinates;\n};\n\nclass Solution {\npublic:\n    int getImportance(vector<Employee*> e, int id) { return 0; }\n};';
  const out = stripProvided(code, definedTypes(judge));
  assert.doesNotMatch(out, /^class Employee \{\npublic:/m);
  assert.match(out, /class Solution/);
  assert.match(stripProvided('struct ListNode {\n  int val; ListNode* next;\n};\nclass Solution {};'), /^\s*class Solution \{\};$/m);
});

test('pitfall checker: "→ returns X" claims dropped, inputs read by name or position', async () => {
  const { dropBugClaim, parseInput, blocksOf } = await import('../tools/check-pitfalls.mjs');
  assert.equal(dropBugClaim('⚠️ Bug: using `int` for sums → returns 294967296'), '⚠️ Bug: using `int` for sums.');
  assert.equal(dropBugClaim('`Input: [1]` → `Expected: 1`'), '`Input: [1]` → `Expected: 1`');   // only Bug lines change
  assert.deepEqual(parseInput('nums=[1,2], k=3', [{ name: 'nums' }, { name: 'k' }]), [[1, 2], 3]);
  assert.deepEqual(parseInput('k = 3, nums = [1]', [{ name: 'nums' }, { name: 'k' }]), [[1], 3]);
  assert.deepEqual(parseInput('"23"', [{ name: 'digits' }]), ['23']);
  assert.equal(parseInput('nums = [5] * 20', [{ name: 'nums' }]), null);   // not plain JSON: not checked
  assert.deepEqual(blocksOf('**A** - x\n`Input: n = 2` → `Expected: 1`\n⚠️ Bug: b → returns 0').map(b => [b.input, b.expected]), [['n = 2', '1']]);
});
