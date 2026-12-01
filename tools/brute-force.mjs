#!/usr/bin/env node
// tools/brute-force.mjs — Feature 3: Hint 5 teaches the way to the optimal
// solution. For each VERIFIED problem, Adaption writes the straightforward brute
// force (C++, LeetCode's exact signature), its TC/SC, and "from brute force to
// optimal": what is slow and the key idea that fixes it. Saved into the hint
// file (file.brute) ONLY when the brute force compiles, passes ALL of LeetCode's
// examples (tools/examples.mjs) and really is slower than the optimal one.
//
//   node tools/brute-force.mjs [--concurrency 3] [--limit N] [--only <slug>] [--port 8792] [--no-publish]
// State: data/brute-state.json · log: logs/brute-<UTC date>.log

import { readFileSync, writeFileSync, readdirSync, mkdirSync, renameSync, appendFileSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isTrusted } from './trust.mjs';
import { buildProblemContext } from '../shared/prompts.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, 'cache-site', 'cache');
const STATE = join(ROOT, 'data', 'brute-state.json');
export const MAX_TRIES = 2;

const read = (p, d) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
const writeAtomic = (p, data, pretty = 2) => { writeFileSync(p + '.tmp', JSON.stringify(data, null, pretty) + '\n'); renameSync(p + '.tmp', p); };
mkdirSync(join(ROOT, 'logs'), { recursive: true });
const logFile = join(ROOT, 'logs', `brute-${new Date().toISOString().slice(0, 10)}.log`);
const log = (...a) => { const l = `${new Date().toISOString().slice(11, 19)} ${a.join(' ')}`; console.log(l); try { appendFileSync(logFile, l + '\n'); } catch {} };

export function buildBrutePrompt(problem, file, feedback = '') {
  return `You are an interview coach. A student has seen the OPTIMAL solution below. Show them the BRUTE FORCE a candidate would
naturally write first, and how to get from it to the optimal one.

${buildProblemContext(problem)}

OPTIMAL C++ SOLUTION (verified, ${file.tc || '?'} time, ${file.sc || '?'} space):
\`\`\`cpp
${file.code.cpp}
\`\`\`

Write:
1. BRUTE FORCE: the simplest CORRECT C++ solution — the obvious exhaustive or naive approach (try every pair / every
   subarray / every option, simulate literally, recompute instead of remember). It must be genuinely SLOWER than the optimal
   (a worse time complexity) and must still return the right answer on every valid input. Use LeetCode's exact class and
   method signature from the starter code above, standard library only, no main(), no I/O. Clear and short.
2. Its time and space complexity.
3. WHAT IS SLOW: one or two sentences — the exact work the brute force repeats or wastes.
4. KEY IDEA: one or two sentences — the insight that removes that waste and leads to the optimal solution.
   Refer to the optimal solution's actual approach. No code here.
${feedback ? `\nIMPORTANT — your previous brute force was rejected: ${feedback}\n` : ''}
Respond ONLY in this exact format:
---BRUTE---
\`\`\`cpp
...
\`\`\`
---TC---
O(...)
---SC---
O(...)
---SLOW---
...
---IDEA---
...
---END---`;
}

// The reply → { code, tc, sc, slow, idea } or null
export function parseBrute(text) {
  const t = String(text || '');
  const sec = (name, next) => { const m = t.match(new RegExp(`---${name}---\\s*([\\s\\S]*?)\\s*---${next}---`)); return m ? m[1].trim() : ''; };
  const code = (sec('BRUTE', 'TC').match(/```(?:cpp|c\+\+)?\s*\n([\s\S]*?)```/) || [])[1]?.trim() || '';
  const out = { code, tc: sec('TC', 'SC').split('\n')[0].trim(), sc: sec('SC', 'SLOW').split('\n')[0].trim(), slow: sec('SLOW', 'IDEA'), idea: sec('IDEA', 'END') };
  return out.code && out.tc && out.slow && out.idea ? out : null;
}

// Which verified files still need a brute force (pure, tested)
export function needsBrute(file, entry = {}) {
  return !!file?.code?.cpp && isTrusted(file) && file.verified?.strict?.ok !== false && !file.brute?.verified && !entry.done && (entry.tries || 0) < MAX_TRIES;
}

async function main() {
  const argv = process.argv.slice(2);
  const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
  const concurrency = Number(opt('--concurrency', 3));
  const limit = Number(opt('--limit', Infinity));
  const only = argv.flatMap((a, i) => (a === '--only' ? [argv[i + 1]] : []));
  const port = opt('--port', '8792');
  const { leetcode, problemData, listProblems, compileError } = await import('./prefill.mjs');
  const { runExamples } = await import('./examples.mjs');
  const { compareComplexity } = await import('../api/ai.js');
  const state = read(STATE, {});
  const saveState = () => writeAtomic(STATE, state, 1);

  const likes = Object.fromEntries((await listProblems()).map(q => [q.titleSlug, q.likes || 0]));
  const slugs = (only.length ? only : readdirSync(CACHE).filter(n => /^[a-z0-9-]+\.json$/.test(n)).map(n => n.slice(0, -5)))
    .filter(s => needsBrute(read(join(CACHE, `${s}.json`), null), state[s]))
    .sort((a, b) => (likes[b] || 0) - (likes[a] || 0) || a.localeCompare(b))
    .slice(0, limit);
  log(`=== brute force → optimal: ${slugs.length} problem(s), concurrency ${concurrency}`);
  if (!slugs.length) return;

  let proxy = null;
  const up = async () => { try { return (await fetch(`http://localhost:${port}/health`)).ok; } catch { return false; } };
  if (!(await up())) {
    proxy = spawn('node', ['tools/adaption-proxy.mjs', '--port', port], { cwd: ROOT, stdio: 'ignore', detached: true });
    for (let i = 0; i < 30 && !(await up()); i++) await new Promise(r => setTimeout(r, 1000));
  }
  const stop = () => { try { if (proxy) process.kill(-proxy.pid); } catch {} };
  process.on('exit', stop); process.on('SIGINT', () => process.exit(130)); process.on('SIGTERM', () => process.exit(143));

  // An EMPTY reply means the model spent its whole budget thinking: ask again in brief mode
  // (lowEffort: less thinking, so the answer fits) — an empty reply never counts as a try
  const ask = async prompt => {
    for (const lowEffort of [false, true]) {
      const res = await fetch(`http://localhost:${port}/v1/raw`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, lowEffort }), signal: AbortSignal.timeout(20 * 60000) });
      if (res.status === 429 || res.status >= 500) throw Object.assign(new Error(`AI busy (${res.status})`), { transient: true });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = (await res.json()).text || '';
      if (text.trim()) return text;
    }
    throw Object.assign(new Error('empty reply twice'), { transient: true });
  };

  let lastPublish = Date.now();   // publish at most once an hour: fewer commits on main
  let next = 0, saved = 0, rejected = 0, done = 0, sinceUpload = 0;
  const publish = () => {
    if (argv.includes('--no-publish')) return;
    try { log('  publish: ' + execFileSync('node', ['tools/publish-cache.mjs'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').pop()); }
    catch (e) { log(`  publish failed: ${String(e.stderr || e.message).split('\n')[0]}`); }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, slugs.length) }, async () => {
    while (next < slugs.length) {
      const slug = slugs[next++];
      const entry = (state[slug] ||= {});
      try {
        const problem = await problemData(slug);
        const file0 = read(join(CACHE, `${slug}.json`), null);
        let feedback = '';
        while (!entry.done && (entry.tries || 0) < MAX_TRIES) {
          let b;
          try { b = parseBrute(await ask(buildBrutePrompt(problem, file0, feedback))); }
          catch (e) {
            if (e.transient || /fetch failed|ECONN|socket|aborted|timed? ?out/i.test(e.message)) { log(`  ${slug}: ${e.message} — later`); await new Promise(r => setTimeout(r, 60000)); break; }
            throw e;
          }
          entry.tries = (entry.tries || 0) + 1;
          if (!b) { feedback = 'the reply was not in the required format'; entry.why = feedback; continue; }
          if (compareComplexity(b.tc, file0.tc)) { entry.why = `brute force is not slower (${b.tc} = optimal ${file0.tc})`; entry.done = 'same-complexity'; break; }
          const err = compileError(b.code, slug, problem.cppSnippet);
          if (err) { feedback = `it did not compile: ${err.split('\n')[0]}`; entry.why = feedback; continue; }
          const ex = await runExamples(slug, b.code, { leetcode });
          if (ex.skipped) { entry.why = `examples can't decide (${ex.skipped})`; entry.done = 'untestable'; break; }
          if (!ex.ok) { feedback = `it gave a wrong answer on LeetCode's examples: ${(ex.failures || []).map(f => f.error || `input ${f.input} → expected ${f.expected}, got ${f.got}`).join('; ').slice(0, 300)}`; entry.why = feedback; continue; }
          // passed: save (re-read the file first — another job may have written it)
          const file = read(join(CACHE, `${slug}.json`), null);
          if (!file || file.code?.cpp !== file0.code.cpp) { entry.why = 'the optimal solution changed meanwhile'; break; }
          file.brute = { code: b.code, tc: b.tc, sc: b.sc, slow: b.slow, idea: b.idea, verified: { examples: `${ex.passed}/${ex.total}`, at: new Date().toISOString().slice(0, 10) } };
          writeAtomic(join(CACHE, `${slug}.json`), file);
          entry.done = 'saved'; entry.why = ''; saved++; sinceUpload++;
          log(`  ✓ ${slug}: brute ${b.tc} → optimal ${file0.tc} · ${ex.passed}/${ex.total} examples`);
        }
        if (entry.done !== 'saved' && entry.why) { rejected++; log(`  – ${slug}: ${entry.why}`); }
      } catch (e) { log(`  ${slug}: error ${e.message}`); }
      entry.at = new Date().toISOString();
      saveState();
      if (++done % 25 === 0) log(`progress: ${done}/${slugs.length} · ${saved} saved, ${rejected} not saved`);
      if (sinceUpload && Date.now() - lastPublish >= 60 * 60000) { sinceUpload = 0; lastPublish = Date.now(); publish(); }
    }
  }));
  log(`=== done: ${done} · ${saved} saved, ${rejected} not saved`);
  publish();
  stop();
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch(e => { log(`error: ${e.stack || e.message}`); process.exit(1); });
