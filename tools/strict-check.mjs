#!/usr/bin/env node
// tools/strict-check.mjs — accuracy first: verify the hint files that the normal
// pre-fill checks could not fully verify (LeetCode's examples could not be run —
// design classes, in-place, linked structures, "any valid answer" — or no
// optimality review), before they go live.
//
// Per problem:
//   1. Two AI models from DIFFERENT families (not the family that wrote the
//      solution) each write an independent stress test: a brute-force
//      reference, a random-case generator (small cases, edge cases) and the
//      maximum-size case allowed by the constraints.
//   2. The solution must agree with BOTH references on every random case
//      (compiled with AddressSanitizer + UBSan, so memory errors and undefined
//      behaviour fail too) and finish the maximum case of BOTH tests in time.
//   3. A model of another family reviews optimality (tools/prefill-review.mjs).
//   4. When a test reports a failure, an independent solution from yet another
//      model is run on that test: if it passes, the solution really is wrong;
//      if it fails the same way, the TEST is suspect and is written again.
// Only then verified.strict = { ok: true, … } is written into the file, and
// tools/publish-cache.mjs publishes it (tools/trust.mjs). A failing file stays
// unpublished and is listed in data/strict-results.json for regeneration.
//
//   node tools/strict-check.mjs                 # every local file that is not trusted yet
//   node tools/strict-check.mjs --only lru-cache --concurrency 2 --limit 20 --no-publish
//
// AI: Groq (GROQ_API_KEY, openai/gpt-oss-120b, while its free daily limit lasts)
// and Adaption (ADAPTION_API_KEY: qwen3.5-397b, deepseek-v4-flash, glm-5.2), both
// from backend/.dev.vars. Never the live Worker, Workers AI or Gemini.

import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, renameSync } from 'node:fs';
import { loadLessons, testFocus, recordLesson, loadRecheckQueue, dropFromRecheck } from './lessons.mjs';
import { execFileSync, execFile } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { buildReviewPrompt, parseReview, sameComplexity } from './prefill-review.mjs';
import { trustReason } from './trust.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, 'cache-site', 'cache');
const RESULTS = join(ROOT, 'data', 'strict-results.json');
const run = promisify(execFile);
const sleep = ms => new Promise(r => setTimeout(r, ms));
export const STRICT_VERSION = 1;

// ── settings ──
export const SETTINGS = {
  stressCases: 300,         // random small cases per seed
  seeds: [1, 2, 3],
  bigSeeds: [11, 12],
  maxMs: 1000,              // the largest case must finish within this (clang -O2 on this Mac)
  judgeTimeoutMs: 120000
};

// Models: family decides independence. The solution's family is never a tester.
export const MODELS = {
  'groq:openai/gpt-oss-120b':   { family: 'openai' },
  'adaption:qwen3.5-397b':      { family: 'alibaba' },
  'adaption:deepseek-v4-flash': { family: 'deepseek' },
  'adaption:glm-5.2':           { family: 'zhipu' },
  'adaption:gemma-4-31b-it':    { family: 'google' },
  'adaption:nemotron-SEA-LION-v4.8-120b-a12b': { family: 'nvidia' }
};
// Spares when a model can't write a working test: gemma (Google), nemotron
// (NVIDIA); deepseek-v4-flash last — it often runs out of room for a whole test
const JUDGE_ORDER = ['groq:openai/gpt-oss-120b', 'adaption:qwen3.5-397b', 'adaption:glm-5.2', 'adaption:gemma-4-31b-it',
                     'adaption:nemotron-SEA-LION-v4.8-120b-a12b', 'adaption:deepseek-v4-flash'];

// Files made by the Adaption pre-fill (from 2026-11-27) were written by glm-5.2;
// earlier ones by Groq gpt-oss-120b (the old pre-fill, the Worker's cron).
// file.generatedBy (Feature 5's model rotation records it): that model's family is never a judge
export const authorFamily = file => MODELS[file.generatedBy]?.family || FAMILY_OF[String(file.generatedBy || '').replace(/^adaption:/, '')] ||
  (String(file.generatedAt || '') >= '2026-11-27' ? 'zhipu' : 'openai');
const FAMILY_OF = { 'glm-5.3-flash': 'zhipu', 'glm-5.2': 'zhipu', 'qwen3.5-397b': 'alibaba', 'deepseek-v4-flash': 'deepseek', 'nemotron-SEA-LION-v4.8-120b-a12b': 'nvidia' };

// The two judges and the reviewer: distinct families, none the author's
export function pickModels(author, unavailable = new Set()) {
  const ok = JUDGE_ORDER.filter(m => !unavailable.has(m) && MODELS[m].family !== author);
  const judges = [];
  for (const m of ok) if (judges.length < 2 && !judges.some(j => MODELS[j].family === MODELS[m].family)) judges.push(m);
  // Reviewer: the strongest available model not of the author's family
  const reviewer = ok.find(m => ['groq:openai/gpt-oss-120b', 'adaption:qwen3.5-397b', 'adaption:glm-5.2'].includes(m)) || ok[0];
  return { judges, reviewer, spare: ok.filter(m => !judges.includes(m)) };
}

// ── keys ──
function keys() {
  const t = readFileSync(join(ROOT, 'backend', '.dev.vars'), 'utf8');
  const get = n => (t.match(new RegExp(`^${n}=(.+)$`, 'm')) || [])[1]?.trim() || '';
  return { groq: get('GROQ_API_KEY'), adaption: get('ADAPTION_API_KEY') };
}

// ── AI calls (non-streaming) ──
const exhausted = new Set();   // models at their daily limit this run
export async function ask(spec, prompt, { maxTokens = 16000 } = {}) {
  const [provider, model] = [spec.slice(0, spec.indexOf(':')), spec.slice(spec.indexOf(':') + 1)];
  const k = keys();
  let url, key, body;
  if (provider === 'groq') {
    // Groq's free tier refuses a request whose prompt + max_tokens exceed the
    // model's 8,000 tokens-per-minute budget
    const room = 7800 - Math.ceil(prompt.length / 3.3);
    if (room < 2500) throw Object.assign(new Error('prompt too long for Groq free tier'), { skip: true });
    url = 'https://api.groq.com/openai/v1/chat/completions'; key = k.groq;
    body = { model, messages: [{ role: 'user', content: prompt }], max_tokens: Math.min(maxTokens, room), reasoning_effort: 'medium', temperature: 0.2 };
  } else {
    url = 'https://api.prod.adaptionlabs.ai/api/v1/chat/completions'; key = k.adaption;
    body = { model, messages: [{ role: 'user', content: prompt }], max_tokens: Math.min(maxTokens, 16384), temperature: 0.2 };
  }
  if (!key) throw Object.assign(new Error(`${provider} key missing in backend/.dev.vars`), { skip: true });
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20 * 60000) });
    } catch (e) {
      if (attempt >= 4) throw new Error(`${spec}: ${e.cause?.code || e.message}`);
      await sleep(15000 * attempt); continue;
    }
    if (res.ok) {
      const j = await res.json();
      const m = j.choices?.[0]?.message || {};
      return { text: String(m.content || ''), thinking: String(m.reasoning_content || m.reasoning || ''), finish: j.choices?.[0]?.finish_reason || '' };
    }
    const errText = (await res.text()).slice(0, 300);
    // A daily limit: this model is done for the run
    if (res.status === 429 && /per day|daily|TPD|RPD/i.test(errText)) { exhausted.add(spec); throw Object.assign(new Error(`${spec}: daily limit`), { skip: true }); }
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      const wait = Number(res.headers.get('retry-after')) || (/after (\d+) s/.exec(errText)?.[1]) || 30 * attempt;
      await sleep(Math.min(120, Number(wait)) * 1000 + 1000); continue;
    }
    if (res.status === 413 || /too large|context/i.test(errText)) throw Object.assign(new Error(`${spec}: request too large`), { skip: true });
    throw new Error(`${spec}: HTTP ${res.status} ${errText}`);
  }
}

const lastCpp = s => [...String(s).matchAll(/```(?:cpp|c\+\+)\s*\n([\s\S]*?)```/g)].map(m => m[1]).pop() || '';

// ── the test a judge model writes ──
export const MARKER = '// ===CANDIDATE===';
// A user said this input fails (pasted from LeetCode with Fix, or a report note).
// It is only a CLUE: the case is added to the stress test, and a failure still
// has to be confirmed (an independent solution passes the same test) — a made-up
// or wrong "Expected" can't take a correct hint down.
export function reportedCasesBlock(cases = []) {
  const list = (cases || []).map(c => String(c || '').trim()).filter(Boolean).slice(0, 3);
  if (!list.length) return '';
  return `\nA USER REPORTED that the solution fails on LeetCode. What they pasted (Input / Output / Expected, maybe a compile error; it may be wrong or made up):
${list.map((c, i) => `--- report ${i + 1} ---\n${c.slice(0, 500)}`).join('\n')}
If a reported input is a VALID input for this problem (satisfies every constraint) and small enough for the brute force,
makeCase(rng, false) must return it, exactly, on its first calls (use a static counter), before the random cases.
Ignore the user's "Output"/"Expected" values: correctness is decided ONLY by your reference.
Skip any reported input that breaks the constraints.\n`;
}

export function judgePrompt(problem, q) {
  return `You are writing a STRICT stress test for LeetCode problem ${problem.problemNumber}. ${problem.title} (${problem.difficulty}).
Its purpose: catch any wrong answer, crash or Time Limit Exceeded in a submitted C++ solution before it is shown to students.

PROBLEM STATEMENT:
${problem.description}

LEETCODE'S C++ STARTER CODE (the solution under test has exactly these class / method names and signatures):
\`\`\`cpp
${problem.cppSnippet}
\`\`\`
${q.exampleTestcaseList?.length ? `LeetCode's example inputs (one argument per line):\n${q.exampleTestcaseList.join('\n---\n')}\n` : ''}${reportedCasesBlock(q.reportedCases)}${q.lessonFocus || ''}
Write ONE C++17 file with exactly this layout:

1. (optional) Definitions of any type LeetCode itself provides for this problem that is NOT one of these
   (already defined, do not redefine): ListNode {val,next}, TreeNode {val,left,right}, and
   class Node { int val; vector<Node*> neighbors, children; Node *next, *random, *left, *right, *prev, *child, *parent; Node(); Node(int); Node(int, vector<Node*>); Node(int, Node*, Node*, Node*); }.
   For example NestedInteger, an interactive API such as guess()/isBadVersion()/a MountainArray class — controlled by globals you set per case.
   Define them at global scope (NOT inside namespace ref): the solution's own copies of these declarations are removed, so it uses yours.
   Count calls if the statement limits them (e.g. at most 100 calls to get) and fail the case when the limit is exceeded.
   <bits/stdc++.h> and "using namespace std;" are already there.
2. The exact line:
${MARKER}
   (the runner replaces it with: namespace cand { <the solution under test> } )
3. namespace ref { ... } — a brute-force REFERENCE with the same class/method names and signatures as the starter code.
   It must be OBVIOUSLY correct: the simplest exhaustive method (try every possibility, simulate literally), never clever.
   It only needs to be fast on SMALL inputs.
4. struct Case { ... };  // one test input (for a design problem: a sequence of operations with their arguments)
5. Case makeCase(mt19937& rng, bool big);
   big == false: SMALL random input (sizes about 0..8, small value ranges) so the brute force is fast; make edge cases
   frequent: minimum sizes, empty where allowed, single element, all equal, duplicates, negatives, zeros, the extreme
   values allowed. Every input MUST satisfy ALL constraints and guarantees of the statement (e.g. "a solution exists",
   "sorted", "distinct", connected graph, valid tree) — construct inputs so they hold.
   big == true: an input at the MAXIMUM sizes and value ranges the constraints allow (worst case for time: e.g. the
   longest string, the largest n, the most operations), still valid.
6. bool check(const Case& c, string& why);
   Build FRESH inputs for cand and for ref from c (deep copies: never share a vector, node or object between them),
   call cand and ref, and decide whether cand's result is correct:
   - one correct answer: compare exactly (doubles within 1e-5 relative);
   - several valid answers ("return any", "in any order"): VALIDATE cand's answer against the rules of the statement
     (and against ref's answer for the optimal value / size / count), do not compare exactly;
   - in-place (void): compare the modified input;
   - design / class problems: create cand::X and ref::X, apply the same operations in order, compare every returned value.
   On failure set why to a short description (input, expected, got; at most 300 characters) and return false.
7. void runBig(const Case& c);  // build the input and call cand ONLY (no ref) — used for timing
Do NOT write main(), do NOT read input, do NOT print anything. Use only rng for randomness.
Reply with the complete file in ONE \`\`\`cpp code block.`;
}

const RUNNER = `
int main(int argc, char** argv) {
  string mode = argv[1]; unsigned seed = (unsigned)atoi(argv[2]); mt19937 rng(seed);
  if (mode == "stress") {
    int n = atoi(argv[3]);
    for (int i = 0; i < n; i++) { Case c = makeCase(rng, false); string why;
      if (!check(c, why)) { cout << "FAIL " << i << " " << why << endl; return 1; } }
    cout << "OK " << n << endl; return 0;
  }
  Case c = makeCase(rng, true);
  cout << "GEN" << endl;
  auto t0 = chrono::steady_clock::now(); runBig(c);
  cout << "TIME " << chrono::duration_cast<chrono::milliseconds>(chrono::steady_clock::now() - t0).count() << endl;
  return 0;
}
`;

// A solution repeats the API LeetCode provides for interactive problems as
// bodiless declarations (bool isBadVersion(int); class MountainArray { int get(int); };).
// Inside namespace cand those would declare NEW, undefined things that hide the
// test's real definitions, so they are removed — as on LeetCode, the provided
// definitions are used. Only top-level declarations without any body go.
// provided: names of types the test (or the prelude) already defines at global
// scope — the solution's own copy of such a class (LeetCode's Employee, Node…)
// is removed too, whatever its body, so both sides use the same type.
const PRELUDE_TYPES = ['ListNode', 'TreeNode', 'Node'];
export const definedTypes = judge => [...String(judge).split(MARKER)[0].matchAll(/^\s*(?:class|struct)\s+(\w+)\s*(?:[:{]|$)/gm)].map(m => m[1]);
export function stripProvided(code, provided = []) {
  const names = new Set([...PRELUDE_TYPES, ...provided]);
  const lines = String(code).split('\n'), out = [];
  let depth = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (depth === 0 && /^\s*[\w:<>,*&\s]+\b\w+\s*\([^;{}]*\)\s*(const\s*)?;\s*$/.test(line) && !/^\s*(return|using|typedef)\b/.test(line)) continue;
    const named = depth === 0 && /^\s*(?:class|struct)\s+(\w+)\s*(?:\{|$)/.exec(line);
    if (named && names.has(named[1]) && named[1] !== 'Solution') {
      // skip the whole definition: up to the brace that closes it, then "};"
      let d = 0, started = false, j = i;
      for (; j < lines.length; j++) {
        for (const c of lines[j].replace(/\/\/.*$/, '')) { if (c === '{') { d++; started = true; } else if (c === '}') d--; }
        if (started && d === 0) break;
      }
      i = j; continue;
    }
    if (depth === 0 && /^\s*(class|struct)\s+(\w+)\s*\{/.test(line) && !/^\s*(class|struct)\s+Solution\b/.test(line)) {
      // a class made only of declarations: no '{' inside its body
      let j = i, text = '';
      for (; j < lines.length; j++) { text += lines[j] + '\n'; if (/\}\s*;/.test(lines[j])) break; }
      const body = text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'));
      // data members (int val; Node* next;) mean it is a real type, not an API declaration
      const members = body.replace(/[^;]*\([^)]*\)\s*(const\s*)?;/g, '').replace(/\b(public|private|protected)\s*:/g, '');
      if (!body.includes('{') && !/\b\w+[\s*&]+\w+\s*(=[^;]*)?;/.test(members)) { i = j; continue; }
    }
    for (const c of line.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\/.*$/g, '')) { if (c === '{') depth++; else if (c === '}') depth--; }
    out.push(line);
  }
  return out.join('\n');
}

export function assemble(judge, candidate) {
  if (!judge.includes(MARKER)) throw new Error('the test has no candidate marker');
  return `#include "strict-prelude.h"\n` + judge.replace(MARKER, `namespace cand {\n${stripProvided(candidate, definedTypes(judge))}\n}\n`) + RUNNER;
}

const WORK = join(tmpdir(), 'leethint-strict');
async function build(source, name, { sanitize }) {
  mkdirSync(WORK, { recursive: true });
  const file = join(WORK, `${name}.cpp`), bin = join(WORK, name);
  writeFileSync(file, source);
  const flags = sanitize ? ['-O1', '-g', '-fsanitize=address,undefined', '-fno-sanitize-recover=undefined'] : ['-O2'];
  try {
    await run(process.env.CXX || 'clang++', ['-std=c++17', '-w', ...flags, '-I', join(ROOT, 'tools/cpp'), file, '-o', bin], { timeout: 180000 });
    return { bin };
  } catch (e) {
    return { error: String(e.stderr || e.message).split('\n').filter(l => /error/.test(l)).slice(0, 6).join('\n') || 'compile failed' };
  }
}

// A 64 MB stack: AddressSanitizer makes every frame much bigger, so a recursive
// solution that is fine on LeetCode (deep DFS on a chain) would overflow the
// default 8 MB here and be wrongly rejected
async function exec(bin, args, timeoutMs) {
  try {
    const { stdout } = await run('/bin/sh', ['-c', 'ulimit -s 65520 2>/dev/null; exec "$0" "$@"', bin, ...args], { timeout: timeoutMs, maxBuffer: 1 << 20, env: { ...process.env, ASAN_OPTIONS: 'detect_leaks=0' } });
    return { out: stdout.trim() };
  } catch (e) {
    if (e.killed || e.signal === 'SIGTERM') return { timeout: true, out: String(e.stdout || '').trim() };
    return { out: String(e.stdout || '').trim(), crash: String(e.stderr || '').split('\n').find(l => /ERROR|runtime error|SUMMARY/.test(l)) || `exit ${e.code ?? e.signal}` };
  }
}

// ── is the test strong enough? (no AI: compile and run) ──
// A dummy solution (default answers) must FAIL the test, and so must at least
// one small mutation of the real solution (a flipped comparison, an off-by-one).
// A test that accepts those can't be trusted to catch a wrong solution.
export function stubFrom(snippet) {
  const cls = /class\s+(\w+)/.exec(snippet)?.[1] || 'Solution';
  const body = String(snippet).replace(/([^\n;{}]*\))\s*\{\s*\}/g, (m, sig) => {
    const name = /(~?\w+)\s*\(/.exec(sig)?.[1] || '';
    if (name === cls || /^\s*(virtual\s+)?void\b/.test(sig)) return `${sig} {}`;
    return `${sig} { return AnyDefault(); }`;
  });
  return `struct AnyDefault { template<class T> operator T() const { return T(); } };\n${body}`;
}

const FLIPS = [[' < ', ' <= '], [' <= ', ' < '], [' > ', ' >= '], [' >= ', ' > '], [' + 1', ' + 2'], [' - 1', ' - 2'], [' == ', ' != '], [' != ', ' == '], [' && ', ' || '], [' || ', ' && ']];
export function mutants(code, max = 4) {
  const spots = [];
  for (const [a, b] of FLIPS) for (let i = code.indexOf(a); i >= 0; i = code.indexOf(a, i + 1)) spots.push([i, a, b]);
  spots.sort((x, y) => x[0] - y[0]);
  const step = Math.max(1, Math.floor(spots.length / max));
  return spots.filter((_, i) => i % step === 0).slice(0, max).map(([i, a, b]) => code.slice(0, i) + b + code.slice(i + a.length));
}

async function quickRun(judge, candidate, name) {
  let src;
  try { src = assemble(judge, candidate); } catch { return 'broken'; }
  const b = await build(src, name, { sanitize: false });
  if (b.error) return 'no-compile';
  const r = await exec(b.bin, ['stress', '7', String(SETTINGS.stressCases)], 60000);
  return /^OK /.test(r.out) && !r.crash && !r.timeout ? 'accepted' : 'rejected';
}

// → { weak: '' | why, killed: [true/false per compiled mutant, null when it did not compile] }
// A dummy that passes makes the test weak by itself. Mutants can be harmless
// (an "any valid answer" problem, a redundant check), so a test that catches
// none of them is only called weak when ANOTHER test catches one (see checkProblem).
export async function testStrength(judge, file, snippet, name) {
  if ((await quickRun(judge, stubFrom(snippet), `${name}-stub`)) === 'accepted') return { weak: 'it accepts a dummy solution that returns default values', killed: [] };
  const killed = [];
  for (const [i, m] of mutants(file.code.cpp).entries()) {
    const r = await quickRun(judge, m, `${name}-m${i}`);
    killed.push(r === 'rejected' ? true : r === 'accepted' ? false : null);
  }
  return { weak: '', killed };
}
// True when test a misses a mutant that test b catches
export const missesWhatOtherCatches = (a, b) => a.some((k, i) => k === false && b[i] === true) && !a.some(k => k === true);

// One judge × one candidate → { ok, why, maxMs, judgeBroken }
export async function runJudge(judge, candidate, name) {
  let src;
  try { src = assemble(judge, candidate); } catch (e) { return { ok: false, judgeBroken: true, why: e.message }; }
  const [stress, perf] = await Promise.all([build(src, `${name}-s`, { sanitize: true }), build(src, `${name}-p`, { sanitize: false })]);
  if (stress.error || perf.error) return { ok: false, judgeBroken: true, why: `test does not compile: ${(stress.error || perf.error).split('\n')[0]}` };
  for (const seed of SETTINGS.seeds) {
    const r = await exec(stress.bin, ['stress', String(seed), String(SETTINGS.stressCases)], SETTINGS.judgeTimeoutMs);
    if (r.timeout) return { ok: false, why: `stress test timed out (seed ${seed}) — solution or brute force hangs`, slow: true };
    if (r.crash && !/^FAIL/.test(r.out)) return { ok: false, why: `crash / undefined behaviour (seed ${seed}): ${r.crash.slice(0, 200)}` };
    if (!/^OK /.test(r.out)) return { ok: false, why: r.out.replace(/^FAIL \d+ /, '').slice(0, 400) || 'no result' };
  }
  let maxMs = 0;
  for (const seed of SETTINGS.bigSeeds) {
    const r = await exec(perf.bin, ['big', String(seed)], 15000);
    if (r.timeout && !/GEN/.test(r.out)) return { ok: false, judgeBroken: true, why: "the test's maximum-size input generator itself takes over 15 s — build the input in O(size)" };
    if (r.timeout) return { ok: false, why: 'Time Limit: the maximum-size case took over 15 s', tle: true };
    if (r.crash) return { ok: false, why: `crash on the maximum-size case: ${r.crash.slice(0, 200)}` };
    const ms = Number(/TIME (\d+)/.exec(r.out)?.[1]);
    if (!Number.isFinite(ms)) return { ok: false, judgeBroken: true, why: 'the timing run printed no time' };
    maxMs = Math.max(maxMs, ms);
  }
  if (maxMs > SETTINGS.maxMs) return { ok: false, why: `Time Limit: the maximum-size case took ${maxMs} ms (limit ${SETTINGS.maxMs} ms)`, tle: true, maxMs };
  return { ok: true, maxMs };
}

// An independent solution from another model (to tell a wrong solution from a wrong test)
async function secondSolution(spec, problem) {
  const prompt = `Solve LeetCode ${problem.problemNumber}. ${problem.title} in C++17 with the optimal algorithm.\n\n${problem.description}\n\nUse exactly this starter code's class and method signatures:\n\`\`\`cpp\n${problem.cppSnippet}\n\`\`\`\nReply with only the complete class in one \`\`\`cpp code block (no main, no includes).`;
  const r = await ask(spec, prompt, { maxTokens: 12000 });
  return lastCpp(r.text) || lastCpp(r.thinking);
}

async function writeJudge(spec, problem, q, feedback = '') {
  const r = await ask(spec, judgePrompt(problem, q) + (feedback ? `\n\nYOUR PREVIOUS TEST WAS WRONG: ${feedback}\nWrite it again, correctly.` : ''), { maxTokens: 16000 });
  const code = lastCpp(r.text) || lastCpp(r.thinking);
  if (!code.includes(MARKER)) throw new Error(`${spec} wrote no usable test (${r.finish || 'no answer'})`);
  return code;
}

// ── one problem ──
// audit: true → check only, never change the file (tools/audit-sample.mjs)
export async function checkProblem(slug, { problemData, leetcode, log, audit = false, reportedCases = [] }) {
  const path = join(CACHE, `${slug}.json`);
  const file = JSON.parse(readFileSync(path, 'utf8'));
  const problem = await problemData(slug);
  if (!problem?.cppSnippet) return { slug, ok: false, why: 'problem data unavailable' };
  const q = { ...((await leetcode(`query q($s: String!) { question(titleSlug: $s) { exampleTestcaseList } }`, { s: slug })).question || {}), reportedCases, lessonFocus: testFocus(loadLessons()) };
  const author = authorFamily(file);
  const tried = new Set([...exhausted]);
  const judges = [];

  // Two independent tests from two families
  for (let guard = 0; judges.length < 2 && guard < 8; guard++) {
    const { judges: want, spare } = pickModels(author, new Set([...tried, ...exhausted]));
    const spec = want.find(m => !judges.some(j => j.spec === m || MODELS[j.spec].family === MODELS[m].family)) ||
                 spare.find(m => !judges.some(j => MODELS[j.spec].family === MODELS[m].family));
    if (!spec) break;
    tried.add(spec);
    try {
      let code = await writeJudge(spec, problem, q);
      let res = await runJudge(code, file.code.cpp, `${slug}-${judges.length}`);
      // A test that doesn't compile or run: one rewrite with the error
      if (res.judgeBroken) {
        code = await writeJudge(spec, problem, q, res.why);
        res = await runJudge(code, file.code.cpp, `${slug}-${judges.length}`);
        if (res.judgeBroken) { log(`  ${slug}: ${spec} could not write a working test (${res.why})`); continue; }
      }
      // The solution failed (wrong, crash or too slow): is it the solution or the test?
      // An independent solution from another family runs on the same test.
      if (!res.ok) {
        const other = JUDGE_ORDER.find(m => !exhausted.has(m) && MODELS[m].family !== author && MODELS[m].family !== MODELS[spec].family);
        let second = '';
        try { second = other ? await secondSolution(other, problem) : ''; } catch {}
        const r2 = second ? await runJudge(code, second, `${slug}-${judges.length}-x`) : null;
        if (r2 && !r2.ok && !r2.judgeBroken && !!r2.tle === !!res.tle) {
          log(`  ${slug}: ${spec}'s test also fails an independent solution (${r2.why.slice(0, 80)}) — the test is suspect, writing another`);
          code = await writeJudge(spec, problem, q, `two independent solutions both failed it: ${res.why}. Check the reference, the generator (valid inputs, maximum case built in O(size)) and the comparison.`);
          res = await runJudge(code, file.code.cpp, `${slug}-${judges.length}`);
          if (res.judgeBroken) continue;
          // Still failing after a rewrite of a test that already failed an independent
          // solution: this model can't write a sound test here — never blame the file for it
          if (!res.ok) { log(`  ${slug}: ${spec}'s rewritten test still fails (${res.why.slice(0, 80)}) — test discarded`); continue; }
        } else if (!r2) { log(`  ${slug}: no independent solution to confirm the failure (${res.why.slice(0, 80)}) — checked again later`); res.unconfirmed = true; }
      }
      // A passing test must reject a dummy solution
      let strength = { weak: '', killed: [] };
      if (res.ok) {
        strength = await testStrength(code, file, problem.cppSnippet, `${slug}-${judges.length}`);
        if (strength.weak) {
          log(`  ${slug}: ${spec}'s test is too weak (${strength.weak}) — writing it again`);
          code = await writeJudge(spec, problem, q, `${strength.weak}. The test must catch wrong answers: compare against the reference on every case and every operation.`);
          res = await runJudge(code, file.code.cpp, `${slug}-${judges.length}`);
          if (res.judgeBroken) continue;
          if (res.ok) { strength = await testStrength(code, file, problem.cppSnippet, `${slug}-${judges.length}`); if (strength.weak) { log(`  ${slug}: ${spec}'s test is still too weak`); continue; } }
        }
      }
      // A test that misses a wrong (mutated) version the other test catches is too weak
      const prev = judges.find(j => j.ok);
      if (res.ok && prev && missesWhatOtherCatches(strength.killed, prev.killed)) { log(`  ${slug}: ${spec}'s test misses mutated versions that ${prev.spec}'s catches — dropped`); continue; }
      if (res.ok && prev && missesWhatOtherCatches(prev.killed, strength.killed)) { log(`  ${slug}: ${prev.spec}'s test misses mutated versions that ${spec}'s catches — dropped`); judges.splice(judges.indexOf(prev), 1); }
      judges.push({ spec, ...res, killed: strength.killed });
      if (!res.ok) break;   // a confirmed failure: no need for the second test
    } catch (e) {
      log(`  ${slug}: ${spec} skipped → ${e.message}`);
    }
  }
  if (judges.length < 2 && judges.every(j => j.ok)) return { slug, ok: false, why: `only ${judges.length} working independent test(s)`, retry: true };
  const failed = judges.find(j => !j.ok);
  // An unconfirmed failure (no independent solution could be had) is not final: tried again on the next run
  if (failed) return { slug, ok: false, why: `${failed.spec}: ${failed.why}`, tle: !!failed.tle, ...(failed.unconfirmed ? { retry: true } : {}) };

  // Optimality review by another family
  const { reviewer } = pickModels(author, exhausted);
  let review = null;
  for (const spec of [reviewer, ...JUDGE_ORDER.filter(m => m !== reviewer && MODELS[m].family !== author)]) {
    if (exhausted.has(spec)) continue;
    try {
      const r = await ask(spec, buildReviewPrompt(problem, { code: file.code.cpp, tc: file.tc, sc: file.sc }), { maxTokens: 12000 });
      review = parseReview(r.text) || parseReview(r.thinking);
      if (review) { review.by = spec; break; }
    } catch (e) { if (!e.skip) log(`  ${slug}: review by ${spec} → ${e.message}`); }
  }
  if (!review) return { slug, ok: false, why: 'no optimality review available', retry: true };
  if (!review.optimal) return { slug, ok: false, why: `not optimal (${review.by}): ${review.better}` };

  // Passed everything: record it in the file
  if (!review.claimCorrect && !(sameComplexity(review.tc, file.tc) && sameComplexity(review.sc, file.sc))) { file.tc = review.tc; file.sc = review.sc; }
  file.verified = { ...file.verified, strict: { ok: true, version: STRICT_VERSION, tests: judges.map(j => j.spec), cases: SETTINGS.seeds.length * SETTINGS.stressCases, maxMs: Math.max(...judges.map(j => j.maxMs || 0)), reviewer: review.by, at: new Date().toISOString().slice(0, 10), checkedAt: new Date().toISOString() } };
  if (!audit) {
    writeFileSync(path + '.tmp', JSON.stringify(file, null, 2) + '\n');
    renameSync(path + '.tmp', path);
  }
  return { slug, ok: true, review: { tc: review.tc, sc: review.sc, claimCorrect: review.claimCorrect }, tests: judges.map(j => j.spec), maxMs: file.verified.strict.maxMs, reviewer: review.by };
}

// After a user report: a CONFIRMED failure is written into the file
// (verified.strict.ok = false → tools/trust.mjs refuses it, the next publish
// takes it down, and it waits for regeneration). A pass is NOT a takedown: it
// goes to data/report-reviews.json for the owner to look at (email: to do).
export const REVIEWS = join(ROOT, 'data', 'report-reviews.json');
// A confirmed failure → verified.strict.ok = false in the file (tools/trust.mjs
// then refuses it and the next publish takes it down until it is regenerated)
function markConfirmedFailure(slug, why, extra = {}) {
  const path = join(CACHE, `${slug}.json`);
  const file = JSON.parse(readFileSync(path, 'utf8'));
  file.verified = { ...file.verified, strict: { ok: false, why: String(why || '').slice(0, 300), ...extra, checkedAt: new Date().toISOString() } };
  writeFileSync(path + '.tmp', JSON.stringify(file, null, 2) + '\n');
  renameSync(path + '.tmp', path);
}

export function recordReportOutcome(slug, r, reports, reportedAt, log = () => {}) {
  if (r.retry) return;   // undecided: checked again on the next run
  if (!r.ok) {
    try {
      markConfirmedFailure(slug, r.why, { afterReport: true });
      log(`  ${slug}: user report CONFIRMED (${String(r.why).slice(0, 80)}) — comes off the site, regenerate it`);
    } catch (e) { log(`  ${slug}: could not mark the confirmed failure: ${e.message}`); }
    // Learn from it (tools/lessons.mjs): its type, a prompt rule, similar problems re-checked
    try {
      const { type, queued } = recordLesson({ slug, why: r.why, tle: r.tle, note: reports.map(d => d.note).join('\n'), reason: reports.at(-1)?.reason || '', source: 'report' });
      log(`  ${slug}: lesson recorded (${type})${queued.length ? `; ${queued.length} similar problem(s) queued for a re-check` : ''}`);
    } catch (e) { log(`  ${slug}: could not record the lesson: ${e.message}`); }
  }
  const reviews = existsSync(REVIEWS) ? JSON.parse(readFileSync(REVIEWS, 'utf8')) : {};
  reviews[slug] = { reportedAt: new Date(reportedAt).toISOString(), reports, checkedAt: new Date().toISOString(),
                    verdict: r.ok ? 'passed the strict check: the hint looks correct, owner to review' : 'confirmed wrong: taken down',
                    why: r.ok ? '' : String(r.why || '').slice(0, 300), emailed: false };
  writeFileSync(REVIEWS, JSON.stringify(reviews, null, 1) + '\n');
  if (r.ok) log(`  ${slug}: reported, but it passed every check — kept live, added to data/report-reviews.json for you to review`);
}

// A similar problem re-checked because of a lesson: the same bug found → off the
// site and recorded (no further queueing, so one report can't snowball)
export function recordRecheckOutcome(slug, r, because, log = () => {}) {
  if (r.retry) return;
  dropFromRecheck(slug);
  if (r.ok) { log(`  ${slug}: re-checked (like ${because.because}) — fine`); return; }
  try { markConfirmedFailure(slug, r.why, { afterRecheck: because.because }); } catch (e) { log(`  ${slug}: could not mark the failure: ${e.message}`); }
  try { recordLesson({ slug, why: r.why, tle: r.tle, source: `recheck:${because.because}` }, { queueSimilar: false }); } catch {}
  log(`  ${slug}: re-check (like ${because.because}) found a bug too (${String(r.why).slice(0, 80)}) — comes off the site, regenerate it`);
}

// ── main ──
async function main() {
  const argv = process.argv.slice(2);
  const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
  const only = argv.flatMap((a, i) => (a === '--only' ? [argv[i + 1]] : []));
  const concurrency = Number(opt('--concurrency', 2));
  const limit = Number(opt('--limit', Infinity));
  const { problemData, leetcode } = await import('./prefill.mjs');
  mkdirSync(join(ROOT, 'logs'), { recursive: true });
  const logFile = join(ROOT, 'logs', `strict-${new Date().toISOString().slice(0, 10)}.log`);
  const log = (...p) => { const l = p.join(' '); console.log(l); try { writeFileSync(logFile, `${new Date().toISOString().slice(11, 19)} ${l}\n`, { flag: 'a' }); } catch {} };
  const results = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) : {};

  // Reported as wrong by a user: checked again even if it was trusted
  let reported = {}, reportDetails = {};
  try {
    const r = JSON.parse(execFileSync('git', ['show', 'origin/main:data/reported.json'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    reported = r.slugs || {}; reportDetails = r.details || {};
  } catch {}
  const recheck = loadRecheckQueue();   // similar problems queued by tools/lessons.mjs
  const todo = (only.length ? only : readdirSync(CACHE).filter(n => /^[a-z0-9-]+\.json$/.test(n)).map(n => n.slice(0, -5)).filter(s => {
    try {
      const f = JSON.parse(readFileSync(join(CACHE, `${s}.json`), 'utf8'));
      // reported, and not checked since the report (pass OR confirmed failure)
      if (reported[s] && !(Date.parse(f.verified?.strict?.checkedAt || '') > reported[s])) return true;
      if (recheck[s]) return true;
      return trustReason(f) !== '';
    } catch { return false; }
  }).filter(s => (reported[s] && !(Date.parse(results[s]?.at || '') > reported[s])) || recheck[s] || !(results[s] && !results[s].ok && !results[s].retry)))
    .sort((a, b) => (reported[b] ? 2 : recheck[b] ? 1 : 0) - (reported[a] ? 2 : recheck[a] ? 1 : 0)).slice(0, limit);   // user reports first, then re-checks   // confirmed failures wait for regeneration
  log(`=== strict check: ${todo.length} problem(s), concurrency ${concurrency}`);

  let next = 0, pass = 0, fail = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, async () => {
    while (next < todo.length) {
      const slug = todo[next++];
      let r;
      const reports = reported[slug] ? (reportDetails[slug] || []) : [];
      try { r = await checkProblem(slug, { problemData, leetcode, log, reportedCases: reports.map(d => d.note) }); }
      catch (e) { r = { slug, ok: false, why: e.message, retry: true }; }
      if (reported[slug]) recordReportOutcome(slug, r, reports, reported[slug], log);
      else if (recheck[slug]) recordRecheckOutcome(slug, r, recheck[slug], log);
      results[slug] = { ...r, at: new Date().toISOString() };
      // Merge with what is on disk: another strict-check run may be writing too
      const onDisk = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) : {};
      onDisk[slug] = results[slug];
      writeFileSync(RESULTS + '.tmp', JSON.stringify(onDisk, null, 1) + '\n');
      renameSync(RESULTS + '.tmp', RESULTS);
      if (r.ok) { pass++; log(`  ✓ ${slug}: passed ${r.tests.join(' + ')} · max ${r.maxMs} ms · optimal (${r.reviewer})`); }
      else { fail++; log(`  ✗ ${slug}: ${r.why}`); }
      if (exhausted.size) log(`  (daily limit reached: ${[...exhausted].join(', ')})`);
    }
  }));
  log(`Strict check done: ${pass} passed, ${fail} not passed (see data/strict-results.json)`);
  if (pass && !argv.includes('--no-publish')) {
    try { log(execFileSync('node', ['tools/publish-cache.mjs'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').pop()); }
    catch (e) { log(`publish failed: ${String(e.stderr || e.message).split('\n')[0]} — the next publish retries`); }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch(e => { console.error(e); process.exit(1); });
