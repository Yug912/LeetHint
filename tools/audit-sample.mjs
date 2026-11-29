#!/usr/bin/env node
// tools/audit-sample.mjs — audit a random sample of LIVE hint files (read-only):
//   1. the full strict check again (tools/strict-check.mjs, audit mode — the
//      file is never changed): two independent stress tests from two AI
//      families, test-strength checks, maximum-size timing, optimality review;
//   2. a hint-quality review by a model of another family: do the hints lead to
//      the code's approach, does Hint 1 avoid giving it away, is the order sensible,
//      are TC/SC right, any factual error.
// Report: logs/audit-<date>.md (+ .json). Nothing is published or taken down.
//
//   node tools/audit-sample.mjs [--n 50] [--seed 7] [--concurrency 1]

import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkProblem, ask, MODELS, authorFamily } from './strict-check.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const N = Number(opt('--n', 50)), SEED = Number(opt('--seed', 7)), CONC = Number(opt('--concurrency', 1));

// Seeded shuffle → the same sample for the same seed
export function sample(list, n, seed) {
  let x = seed >>> 0 || 1;
  const rnd = () => ((x = (x * 1103515245 + 12345) >>> 0) / 4294967296);
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}

export function hintPrompt(problem, f) {
  return `You are a strict reviewer of LeetCode hints for students. Judge these hints for LeetCode ${problem.problemNumber}. ${problem.title} (${problem.difficulty}).

PROBLEM:
${problem.description}

LeetHint's hint ladder is BY DESIGN (do not report these as problems):
  Hint 1 — a nudge: a question about the structure, it must NOT name or describe the technique;
  Hint 2 — names the technique / data structure and shows it on an example;
  Hint 3 — pseudocode of the solution;
  Hint 4 — pitfalls and edge cases (with example inputs).
HINTS:
1. ${f.hints[0]}
2. ${f.hints[1]}
3. ${f.hints[2]}
4. ${f.hints[3]}

APPROACH: ${f.approach}
CLAIMED: time ${f.tc}, space ${f.sc}

SOLUTION CODE (C++):
\`\`\`cpp
${f.code.cpp}
\`\`\`

Check:
- correct: every statement in the hints and approach is true for THIS problem, and the hints lead to the approach the code uses;
- leaks: Hint 1 names or describes the technique (only Hint 1 — Hints 2-4 are meant to reveal more);
- order: each hint does its job above, no hint repeats another;
- complexity: the claimed time and space are right for the code (hash map O(1) average; do not count the output);
- clarity: a student could act on each hint.
Only report REAL problems you can point to (quote the words) and CHECK every claim before you make it
(compute the example yourself). Do not nitpick style.
Reply with ONLY this JSON:
{"correct": true, "leaks": false, "order": true, "complexity": true, "clarity": 1-5, "issues": ["short, concrete; empty if none"]}`;
}

export function parseHintReview(text) {
  const t = String(text || '').replace(/```(?:json)?/g, '');
  // the JSON may be pretty-printed: {\n  "correct": …
  const a = [...t.matchAll(/\{\s*"correct"/g)].pop()?.index ?? -1, e = t.lastIndexOf('}');
  if (a < 0 || e <= a) return null;
  try {
    const r = JSON.parse(t.slice(a, e + 1));
    return typeof r.correct === 'boolean' ? { ...r, issues: Array.isArray(r.issues) ? r.issues.map(String) : [] } : null;
  } catch { return null; }
}

async function main() {
  const { problemData, leetcode } = await import('./prefill.mjs');
  execFileSync('git', ['fetch', '-q', 'origin', 'main'], { cwd: ROOT });
  const live = execFileSync('git', ['ls-tree', '--name-only', 'origin/main', 'cache-site/cache/'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter(f => /\/[a-z0-9-]+\.json$/.test(f)).map(f => f.slice('cache-site/cache/'.length, -5)).sort();
  const picked = sample(live, N, SEED);
  mkdirSync(join(ROOT, 'logs'), { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const logFile = join(ROOT, 'logs', `audit-${day}.log`);
  const log = (...p) => { const l = p.join(' '); console.log(l); try { writeFileSync(logFile, `${new Date().toISOString().slice(11, 19)} ${l}\n`, { flag: 'a' }); } catch {} };
  log(`=== audit: ${picked.length} random live files of ${live.length} (seed ${SEED})`);

  const jsonFile = join(ROOT, 'logs', `audit-${day}.json`);
  const previous = existsSync(jsonFile) ? JSON.parse(readFileSync(jsonFile, 'utf8')) : [];   // a restarted audit reuses finished strict checks
  const results = [];
  let next = 0;
  await Promise.all(Array.from({ length: CONC }, async () => {
    while (next < picked.length) {
      const slug = picked[next++];
      const f = JSON.parse(execFileSync('git', ['show', `origin/main:cache-site/cache/${slug}.json`], { cwd: ROOT, encoding: 'utf8' }));
      const row = { slug, difficulty: f.difficulty, verified: f.verified };
      const earlier = previous.find(r => r.slug === slug && r.strict && !r.strict.retry);
      if (earlier) row.strict = earlier.strict;
      else {
        try { row.strict = await checkProblem(slug, { problemData, leetcode, log, audit: true }); }
        catch (e) { row.strict = { ok: false, why: e.message, retry: true }; }
      }
      // Hint quality by a family other than the author's (and preferably other than the strict reviewer)
      try {
        const problem = await problemData(slug);
        const author = authorFamily(f);
        // Strong judges only (gemma's verdicts proved unreliable: it called correct
        // bitmasks and a correct formula wrong). A hint counts as WRONG only when two
        // judges of different families agree; one judge alone is "unconfirmed".
        const judges = ['groq:openai/gpt-oss-120b', 'adaption:qwen3.5-397b', 'adaption:glm-5.2'].filter(m => MODELS[m].family !== author);
        const verdicts = [];
        for (const spec of judges) {
          if (verdicts.length >= 2) break;
          try {
            const r = await ask(spec, hintPrompt(problem, f), { maxTokens: 12000 });
            const h = parseHintReview(r.text) || parseHintReview(r.thinking);
            if (h) verdicts.push({ ...h, by: spec });
            if (verdicts.length === 1 && h && h.correct && !h.leaks && h.order && h.complexity) break;   // a clean first verdict is enough
          } catch {}
        }
        if (verdicts.length) {
          const both = k => verdicts.length === 2 && verdicts.every(v => k(v));
          const first = verdicts[0];
          const clean = v => v.correct && !v.leaks && v.order && v.complexity;
          row.hints = verdicts.length === 1 || clean(first)
            ? { ...first, confirmed: verdicts.length === 2, unconfirmed: verdicts.length === 1 && !clean(first) }
            : { correct: !both(v => !v.correct), leaks: both(v => v.leaks), order: !both(v => !v.order), complexity: !both(v => !v.complexity),
                clarity: Math.round(verdicts.reduce((a, v) => a + (Number(v.clarity) || 0), 0) / verdicts.length),
                issues: verdicts.flatMap(v => v.issues.map(i => `[${v.by.split(':')[1]}] ${i}`)), by: verdicts.map(v => v.by).join(' + '), confirmed: true };
        }
      } catch (e) { row.hints = null; }
      results.push(row);
      const s = row.strict, h = row.hints;
      const hv = !h ? 'no review' : (h.correct && !h.leaks && h.order && h.complexity) ? `good (clarity ${h.clarity})` : h.unconfirmed ? `unconfirmed issue (one judge): ${h.issues.slice(0, 1).join('')}` : `CONFIRMED ISSUES (${h.by}): ${h.issues.slice(0, 2).join(' | ')}`;
      log(`${s.ok ? '✓' : s.retry ? '?' : '✗'} ${slug} (${f.difficulty}) · strict: ${s.ok ? `passed ${s.tests.join(' + ')}, max ${s.maxMs} ms, optimal (${s.reviewer})` : s.why} · hints: ${hv}`);
      writeFileSync(join(ROOT, 'logs', `audit-${day}.json`), JSON.stringify(results, null, 1));
    }
  }));

  // Summary
  const done = results.filter(r => !r.strict.retry);
  const pass = done.filter(r => r.strict.ok), fail = done.filter(r => !r.strict.ok);
  const reviewed = results.filter(r => r.hints);
  const good = reviewed.filter(r => (r.hints.correct && !r.hints.leaks && r.hints.order && r.hints.complexity) || r.hints.unconfirmed);
  const md = [
    `# Audit of ${results.length} random live hint files (${day}, seed ${SEED})`, '',
    `Strict check (two independent stress tests + timing + optimality review): **${pass.length}/${done.length} passed**` + (results.length - done.length ? ` (${results.length - done.length} could not be decided — no working test or model available)` : ''), '',
    `Hint quality (two judges of other families must agree on a problem): **${good.length}/${reviewed.length} without confirmed issues** (${reviewed.filter(r => r.hints.unconfirmed).length} with an unconfirmed single-judge remark), average clarity ${(reviewed.reduce((a, r) => a + (Number(r.hints.clarity) || 0), 0) / Math.max(1, reviewed.length)).toFixed(1)}/5`, '',
    '## Strict-check failures', ...(fail.length ? fail.map(r => `- ${r.slug}: ${r.strict.why}`) : ['- none']), '',
    '## Hint issues', ...(reviewed.filter(r => !good.includes(r)).map(r => `- ${r.slug} (${r.hints.by}): ${[!r.hints.correct && 'incorrect', r.hints.leaks && 'Hint 1 gives it away', !r.hints.order && 'order', !r.hints.complexity && 'TC/SC'].filter(Boolean).join(', ')} — ${r.hints.issues.join(' | ')}`)), ''
  ].join('\n');
  writeFileSync(join(ROOT, 'logs', `audit-${day}.md`), md);
  log(md);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch(e => { console.error(e); process.exit(1); });
