#!/usr/bin/env node
// tools/finish-remaining.mjs — Feature 5: finish the last, hardest problems in
// the background, whenever the Groq key has quota (run by tools/prefill-nightly.sh
// every 2 hours; nothing to do = a few seconds). Plan: tools/finish-plan.mjs.
//
//   1. Groq at its limit (or no key)? → stop until the next run.
//   2. Easy/Medium with no file      → Groq (tools/prefill-groq.sh)
//   3. Hard with no file             → Adaption, rotating models (tools/finish-plan.mjs ROTATION)
//   4. strict-check failures         → regenerated with what was wrong (tools/regenerate-failures.sh)
//   5. new files                     → strict check (Groq is one of its judges) → published if they pass
//
//   node tools/finish-remaining.mjs [--dry-run]
// Log: logs/finish-remaining.log · tries per problem: data/finish-state.json

import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finishPlan, nothingLeft } from './finish-plan.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dry = process.argv.includes('--dry-run');
const read = (p, d) => { try { return JSON.parse(readFileSync(join(ROOT, p), 'utf8')); } catch { return d; } };
mkdirSync(join(ROOT, 'logs'), { recursive: true });
const log = (...a) => { const l = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} ${a.join(' ')}`; console.log(l); appendFileSync(join(ROOT, 'logs', 'finish-remaining.log'), l + '\n'); };
const run = (cmd, args, env = {}) => {
  try { return execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20, timeout: 3 * 3600e3 }); }
  catch (e) { log(`  ${cmd} ${args[0] || ''} failed: ${String(e.stderr || e.message).trim().split('\n').pop()}`); return String(e.stdout || ''); }
};

// Is there Groq quota right now? (one 1-token request; the key is never printed)
export async function groqAvailable() {
  const key = (readFileSync(join(ROOT, 'backend', '.dev.vars'), 'utf8').match(/^GROQ_API_KEY=(.+)$/m) || [])[1]?.trim();
  if (!key) return { ok: false, why: 'no GROQ_API_KEY in backend/.dev.vars' };
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'openai/gpt-oss-120b', messages: [{ role: 'user', content: 'ok' }], max_tokens: 1 }),
      signal: AbortSignal.timeout(20000)
    });
    if (res.ok) return { ok: true };
    return { ok: false, why: res.status === 429 ? `at its limit${res.headers.get('retry-after') ? ` (retry after ${res.headers.get('retry-after')} s)` : ''}` : `HTTP ${res.status}` };
  } catch (e) { return { ok: false, why: e.message }; }
}

async function main() {
  let busy = '';
  try { busy = execFileSync('pgrep', ['-f', 'node tools/(prefill.mjs|strict-check.mjs)'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* none running */ }
  if (busy && !dry) { log('another pre-fill or strict check is running — next time'); return; }

  const groq = await groqAvailable();
  if (!groq.ok) { log(`Groq not available (${groq.why}) — next try at the next run`); return; }

  const { listProblems } = await import('./prefill.mjs');
  const { PROMPT_VERSION } = await import('../shared/prompts.js');
  const difficulty = Object.fromEntries((await listProblems()).filter(q => !q.paidOnly && !q.isPaidOnly).map(q => [q.titleSlug, q.difficulty]));
  const hasFile = s => read(`cache-site/cache/${s}.json`, null)?.promptVersion === PROMPT_VERSION;
  const finish = read('data/finish-state.json', { regen: {} });
  finish.regen ||= {};
  const plan = finishPlan({ state: read('data/prefill-state.json', {}), groqState: read('data/prefill-state-groq.json', {}),
    hardState: read('data/prefill-state-hard.json', {}), finish, strict: read('data/strict-results.json', {}), difficulty, hasFile });
  log(`Groq available. Left: ${plan.left.groq} Easy/Medium for Groq, ${plan.left.hard} Hard for another model, ${plan.left.regen} to regenerate, ${plan.left.givenUp} given up (stay off the site)`);
  if (nothingLeft(plan)) { log('nothing left to finish'); return; }
  if (dry) { log(`dry run — would do: groq ${plan.groq.join(' ')} | hard ${plan.hard.map(x => `${x.slug}@${x.model}`).join(' ')} | regen ${plan.regen.map(r => `${r.slug}@${r.model}`).join(' ')}`); return; }

  // 2. Easy/Medium on Groq
  if (plan.groq.length) {
    writeFileSync(join(ROOT, 'logs', 'finish-groq.txt'), plan.groq.join('\n') + '\n');
    log(`Groq: ${plan.groq.join(', ')}`);
    finish.groqRuns ||= {};
    for (const s of plan.groq) finish.groqRuns[s] = (finish.groqRuns[s] || 0) + 1;
    writeFileSync(join(ROOT, 'data', 'finish-state.json'), JSON.stringify(finish, null, 1) + '\n');
    run('bash', ['tools/prefill-groq.sh', 'logs/finish-groq.txt']);
  }

  const byModel = list => list.reduce((m, x) => ((m[x.model] ||= []).push(x), m), {});

  // 3. Hard (and Groq's leftovers) on Adaption, rotating models: each try a different one
  let port = 8794;
  for (const [model, items] of Object.entries(byModel(plan.hard))) {
    const slugs = items.map(x => x.slug);
    log(`On adaption:${model}: ${slugs.join(', ')}`);
    finish.tried ||= {};
    for (const s of slugs) finish.tried[s] = [...new Set([...(finish.tried[s] || []), model])];
    writeFileSync(join(ROOT, 'data', 'finish-state.json'), JSON.stringify(finish, null, 1) + '\n');
    const p = String(port++);
    const proxy = spawn('node', ['tools/adaption-proxy.mjs', '--port', p, '--model', model], { cwd: ROOT, stdio: 'ignore', detached: true });
    try {
      for (let i = 0; i < 30; i++) { try { if ((await fetch(`http://localhost:${p}/health`)).ok) break; } catch {} await new Promise(r => setTimeout(r, 1000)); }
      run('node', ['tools/prefill.mjs', ...slugs.flatMap(s => ['--only', s]), '--worker', `http://localhost:${p}`, '--review', '--concurrency', '2', '--pace', '0', '--ignore-live', '--max'],
          { PREFILL_STATE: 'data/prefill-state-hard.json', GENERATED_BY: `adaption:${model}` });
    } finally { try { process.kill(-proxy.pid); } catch { try { proxy.kill(); } catch {} } }
  }

  // 4. Regenerate strict failures, rotating models too (each at most LIMITS.regenTries times)
  for (const [model, items] of Object.entries(byModel(plan.regen))) {
    log(`Regenerating on adaption:${model}: ${items.map(r => r.slug).join(', ')}`);
    writeFileSync(join(ROOT, 'logs', 'regen-notes.json'), JSON.stringify(Object.fromEntries(items.map(r => [r.slug, r.note])), null, 1) + '\n');
    finish.tried ||= {};
    for (const r of items) { finish.regen[r.slug] = (finish.regen[r.slug] || 0) + 1; finish.tried[r.slug] = [...new Set([...(finish.tried[r.slug] || []), model])]; }
    writeFileSync(join(ROOT, 'data', 'finish-state.json'), JSON.stringify(finish, null, 1) + '\n');
    run('bash', ['tools/regenerate-failures.sh'], { REGEN_MODEL: model, REGEN_PORT: String(port++), GENERATED_BY: `adaption:${model}` });   // also strict-checks them and publishes
  }

  // 5. Strict check of what Groq / the other model wrote → published if it passes
  const fresh = [...plan.groq, ...plan.hard.map(x => x.slug)].filter(hasFile);
  if (fresh.length) {
    log(`Strict check: ${fresh.join(', ')}`);
    run('node', ['tools/strict-check.mjs', ...fresh.flatMap(s => ['--only', s]), '--concurrency', '1']);
  }
  log((run('node', ['tools/publish-cache.mjs']).trim().split('\n').pop() || ''));
  log(`run done: ${fresh.length} new file(s) made, ${plan.regen.length} regenerated`);
}

main().catch(e => { log(`error: ${e.message}`); process.exitCode = 1; });
