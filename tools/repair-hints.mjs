#!/usr/bin/env node
// tools/repair-hints.mjs — fix a hint's TEXT without touching the verified code.
//
// For hints that reviewers found wrong (a Hint 4 example that doesn't show its bug, a
// pseudocode slip, a wrong trace, Hint 1 giving the technique away), regenerating the
// whole file would also replace code that already passed its checks. Instead:
//   1. a model of another family than the author rewrites ONLY what the issues point at
//      (everything else stays word for word);
//   2. Hint 4's examples are checked by running the VERIFIED solution on them
//      (tools/check-pitfalls.mjs) — a wrong "Expected" sends it back;
//   3. two judges of two more families review the new hints (tools/audit-sample.mjs'
//      rubric); BOTH must find them clean — otherwise one more try with their remarks;
//   4. only then the file is written (hints/approach only; code and verified untouched).
// The file goes live with the next publish (tools/publish-cache.mjs, the nightly job).
//
//   node tools/repair-hints.mjs --issues <file.json>   { "slug": ["issue", …], … }
//   node tools/repair-hints.mjs --only <slug> --issue "…"   [--dry-run]
// Log: logs/repair-hints.log

import { readFileSync, writeFileSync, renameSync, mkdirSync, appendFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ask, MODELS, authorFamily } from './strict-check.mjs';
import { hintPrompt, parseHintReview } from './audit-sample.mjs';
import { checkFile } from './check-pitfalls.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, 'cache-site', 'cache');
const MAX_TRIES = 3;
const STRONG = ['adaption:qwen3.5-397b', 'groq:openai/gpt-oss-120b', 'adaption:glm-5.2', 'adaption:deepseek-v4-flash'];
// judges only (Groq's free tier refuses long prompts, so more families are needed to get two verdicts)
const JUDGES = [...STRONG, 'adaption:nemotron-SEA-LION-v4.8-120b-a12b'];

export function repairPrompt(problem, f, issues, feedback = '') {
  return `You are fixing the hints of a LeetCode study tool. The SOLUTION CODE below is verified correct — do not change
its approach. Reviewers found these problems in the hints:
${issues.map(i => `- ${i}`).join('\n')}
${feedback ? `\nYour previous fix was rejected: ${feedback}\n` : ''}
PROBLEM: ${problem.title} (${problem.difficulty})
${problem.description}

THE HINT LADDER (by design):
  Hint 1 — a nudge: a question about the problem's structure. It must NOT name or describe the technique.
  Hint 2 — names the technique / data structure and shows it on an example (traces must be computed exactly).
  Hint 3 — pseudocode of the solution (must be correct if implemented literally: initialise before you index).
  Hint 4 — pitfalls, each as:
      **Title** - why it is tricky.
      \`Input: <LeetCode's input format>\` → \`Expected: <the correct output>\`
      ⚠️ Bug: <the mistake> — the example input MUST make that mistake give a wrong answer.

CURRENT HINTS:
1. ${f.hints[0]}
2. ${f.hints[1]}
3. ${f.hints[2]}
4. ${f.hints[3]}
APPROACH: ${f.approach}
TIME ${f.tc} · SPACE ${f.sc}

SOLUTION CODE (C++, verified):
\`\`\`cpp
${f.code.cpp}
\`\`\`

Fix ONLY what the problems above point at. Copy every other hint, sentence and pitfall WORD FOR WORD. Check every
example and trace yourself before writing it (run the solution in your head on the input). If a pitfall cannot be
given a correct example that breaks the bug, replace it with a different, real pitfall in the same format.
Reply with ONLY this JSON (strings may contain markdown and \\n):
{"hints": ["hint 1", "hint 2", "hint 3", "hint 4"], "approach": "the approach (unchanged unless it was wrong)"}`;
}

export function parseRepair(text) {
  const t = String(text || '').replace(/^```(?:json)?\s*|\s*```\s*$/g, '');
  const a = t.indexOf('{"hints"') >= 0 ? t.indexOf('{"hints"') : t.indexOf('{'), e = t.lastIndexOf('}');
  if (a < 0 || e <= a) return null;
  try {
    const r = JSON.parse(t.slice(a, e + 1));
    if (!Array.isArray(r.hints) || r.hints.length !== 4 || !r.hints.every(h => typeof h === 'string' && h.trim().length > 20)) return null;
    return { hints: r.hints.map(h => h.trim()), approach: typeof r.approach === 'string' && r.approach.trim() ? r.approach.trim() : null };
  } catch { return null; }
}

const clean = v => v && v.correct && !v.leaks && v.order && v.complexity;

async function main() {
  const argv = process.argv.slice(2);
  const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
  const dry = argv.includes('--dry-run');
  const issues = opt('--issues') ? JSON.parse(readFileSync(resolve(opt('--issues')), 'utf8'))
               : opt('--only') ? { [opt('--only')]: [opt('--issue', 'Review the hints for any factual error.')] } : null;
  if (!issues) { console.error('usage: --issues file.json | --only slug --issue "…"'); process.exit(2); }
  const { problemData, leetcode } = await import('./prefill.mjs');
  mkdirSync(join(ROOT, 'logs'), { recursive: true });
  const log = (...a) => { const l = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} ${a.join(' ')}`; console.log(l); appendFileSync(join(ROOT, 'logs', 'repair-hints.log'), l + '\n'); };
  log(`=== repair hints: ${Object.keys(issues).length} problem(s)${dry ? ' (dry run)' : ''}`);
  let fixed = 0;
  for (const [slug, list] of Object.entries(issues)) {
    const path = join(CACHE, `${slug}.json`);
    const f = JSON.parse(readFileSync(path, 'utf8'));
    const problem = await problemData(slug);
    const author = authorFamily(f);
    const fixer = STRONG.find(m => MODELS[m].family !== author);
    const judges = JUDGES.filter(m => MODELS[m].family !== author && MODELS[m].family !== MODELS[fixer].family);
    let feedback = '', done = false;
    for (let t = 1; t <= MAX_TRIES && !done; t++) {
      let cand;
      try { const r = await ask(fixer, repairPrompt(problem, f, list, feedback), { maxTokens: 16000 }); cand = parseRepair(r.text) || parseRepair(r.thinking); }
      catch (e) { log(`  ${slug}: ${fixer} failed (${e.message})`); break; }
      if (!cand) { feedback = 'the reply was not the required JSON with 4 hints'; continue; }
      const next = { ...f, hints: cand.hints, approach: cand.approach || f.approach };
      // Hint 4's examples: the verified solution must give the stated "Expected"
      const pit = await checkFile(slug, next, leetcode).catch(() => ({ skipped: 'error' }));
      if (pit.wrong?.length) { feedback = `Hint 4 example(s) have a wrong Expected: ${pit.wrong.map(w => `expected ${JSON.stringify(w.expected)} but the solution returns ${JSON.stringify(w.got)}`).join('; ')}`; log(`  ${slug} try ${t}: ${feedback.slice(0, 160)}`); continue; }
      // two more families must both find the new hints clean
      const verdicts = [];
      for (const j of judges) {
        if (verdicts.length >= 2) break;
        try { const r = await ask(j, hintPrompt(problem, next), { maxTokens: 16384 }); const v = parseHintReview(r.text) || parseHintReview(r.thinking); if (v) verdicts.push({ ...v, by: j }); else log(`  ${slug}: ${j} gave no readable verdict (${r.finish})`); }
        catch (e) { log(`  ${slug}: judge ${j} unavailable (${e.message.slice(0, 80)})`); }
      }
      if (verdicts.length < 2) { log(`  ${slug} try ${t}: not enough judges answered — left as is`); break; }
      if (!verdicts.every(clean)) { feedback = verdicts.filter(v => !clean(v)).flatMap(v => v.issues).join(' | ').slice(0, 800); log(`  ${slug} try ${t}: judges still see: ${feedback.slice(0, 200)}`); continue; }
      if (dry) { log(`  ✓ ${slug}: fixed (dry run, not written)`); done = true; break; }
      // write: re-read first, another job may have changed the file meanwhile
      const now = JSON.parse(readFileSync(path, 'utf8'));
      if (JSON.stringify(now.hints) !== JSON.stringify(f.hints) || now.code?.cpp !== f.code.cpp) { log(`  ${slug}: the file changed meanwhile — skipped`); break; }
      now.hints = next.hints; now.approach = next.approach;
      now.hintsRepaired = { at: new Date().toISOString().slice(0, 10), by: fixer, judges: verdicts.map(v => v.by), issues: list.slice(0, 5) };
      writeFileSync(path + '.tmp', JSON.stringify(now, null, 2) + '\n'); renameSync(path + '.tmp', path);
      log(`  ✓ ${slug}: fixed by ${fixer.split(':')[1]}, approved by ${verdicts.map(v => v.by.split(':')[1]).join(' + ')}${pit.checked ? `, Hint 4 examples run (${pit.checked})` : ''}`);
      fixed++; done = true;
    }
    if (!done) log(`  ✗ ${slug}: not fixed — the original stays`);
  }
  log(`=== done: ${fixed}/${Object.keys(issues).length} fixed`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch(e => { console.error(e); process.exit(1); });
