#!/usr/bin/env node
// tools/translate-verify.mjs — Feature 4: Java, Python and JavaScript versions of
// every VERIFIED C++ solution, each tested on LeetCode's own examples before it
// is saved (tools/lang-examples.mjs). Translations come from Adaption (local
// proxy, glm-5.2). A translation that fails gets ONE retry told what failed;
// still failing → not saved (the panel keeps translating that one live).
//
//   node tools/translate-verify.mjs [--langs python3,javascript,java] [--concurrency 3]
//                                   [--limit N] [--only <slug>] [--port 8791] [--no-publish]
// State: data/translate-state.json · log: logs/translate-<UTC date>.log
// Saved into the hint file: code.<lang> and verified.langs.<lang> = { examples: "3/3", at }

import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, renameSync, appendFileSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isTrusted } from './trust.mjs';
import { RUN_LANGS, DEFAULT_LANGS, exampleSetup, runExamplesLang, toolPaths } from './lang-examples.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, 'cache-site', 'cache');
// --state <file>: a separate progress file, so a second run (e.g. --langs c) can work beside the first
const STATE = (() => { const i = process.argv.indexOf('--state'); return i > 0 ? resolve(ROOT, process.argv[i + 1]) : join(ROOT, 'data', 'translate-state.json'); })();
export const MAX_TRIES = 2;   // first translation + one retry told what failed, per run of a language

const read = (p, d) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
const writeAtomic = (p, data, pretty = 2) => { writeFileSync(p + '.tmp', JSON.stringify(data, null, pretty) + '\n'); renameSync(p + '.tmp', p); };
mkdirSync(join(ROOT, 'logs'), { recursive: true });
const logFile = join(ROOT, 'logs', `translate-${new Date().toISOString().slice(0, 10)}.log`);
const log = (...a) => { const l = `${new Date().toISOString().slice(11, 19)} ${a.join(' ')}`; console.log(l); try { appendFileSync(logFile, l + '\n'); } catch {} };

// One line about what failed, for the log and the retry note
export const failureText = r => r.skipped ? `skipped: ${r.skipped}`
  : (r.failures || []).map(f => f.error || `input ${f.input} → expected ${f.expected}, got ${f.got}`).join('; ').slice(0, 400);

// Which languages a file still needs (pure, tested): verified files only, a
// language LeetCode offers, not already saved, not given up / untestable
export function langsToDo(file, entry = {}, langs = DEFAULT_LANGS, snippets = null) {
  if (!file?.code?.cpp || !isTrusted(file) || file.verified?.strict?.ok === false) return [];
  if (entry.skipped) return [];
  return langs.filter(l => !(file.verified?.langs?.[l]?.ok) && !(entry[l]?.tries >= MAX_TRIES) && (!snippets || snippets[l]));
}

// The retry note: what the previous translation got wrong
export const retryNote = (lang, r) => `Your previous ${lang} translation of this solution FAILED when run on LeetCode's examples: ${failureText(r)}. ` +
  `Translate it again, carefully: same algorithm, LeetCode's exact signature, correct integer types, no helper classes LeetCode doesn't provide.`;

async function main() {
  const argv = process.argv.slice(2);
  const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
  const langs = opt('--langs', DEFAULT_LANGS.join(',')).split(',').filter(l => RUN_LANGS.includes(l));
  const concurrency = Number(opt('--concurrency', 3));
  const limit = Number(opt('--limit', Infinity));
  const only = argv.flatMap((a, i) => (a === '--only' ? [argv[i + 1]] : []));
  const port = opt('--port', '8791');
  const tools = toolPaths();
  const runnable = langs.filter(l => l !== 'java' || tools.javac);
  if (runnable.length < langs.length) log('No JDK found: Java is skipped this run (brew install openjdk)');

  const { leetcode, problemData, listProblems, loadClient, withNote } = await import('./prefill.mjs');
  const state = read(STATE, {});
  const saveState = () => writeAtomic(STATE, state, 1);

  // Most-liked problems first (the ones most people open)
  const likes = Object.fromEntries((await listProblems()).map(q => [q.titleSlug, q.likes || 0]));
  const slugs = (only.length ? only : readdirSync(CACHE).filter(n => /^[a-z0-9-]+\.json$/.test(n)).map(n => n.slice(0, -5)))
    .filter(s => langsToDo(read(join(CACHE, `${s}.json`), null), state[s], runnable).length)
    .sort((a, b) => (likes[b] || 0) - (likes[a] || 0) || a.localeCompare(b))
    .slice(0, limit);
  log(`=== translate + test: ${slugs.length} problem(s), ${runnable.join(', ')}, concurrency ${concurrency}`);
  if (!slugs.length) return;

  // Adaption proxy (glm-5.2) on its own port
  let proxy = null;
  const up = async () => { try { return (await fetch(`http://localhost:${port}/health`)).ok; } catch { return false; } };
  if (!(await up())) {
    proxy = spawn('node', ['tools/adaption-proxy.mjs', '--port', port], { cwd: ROOT, stdio: ['ignore', 'ignore', 'ignore'], detached: true });
    for (let i = 0; i < 30 && !(await up()); i++) await new Promise(r => setTimeout(r, 1000));
  }
  const stop = () => { try { if (proxy) process.kill(-proxy.pid); } catch {} };
  process.on('exit', stop); process.on('SIGINT', () => process.exit(130)); process.on('SIGTERM', () => process.exit(143));
  const client = await loadClient(`http://localhost:${port}`);
  Object.assign(client.TIMEOUTS, { headersMs: 10 * 60000, idleMs: 5 * 60000, totalMs: 20 * 60000 });

  let lastPublish = Date.now();   // publish at most once an hour: fewer commits on main
  let next = 0, saved = 0, failed = 0, skipped = 0, done = 0, sinceUpload = 0, transientStreak = 0;
  const publish = () => {
    if (argv.includes('--no-publish')) return;
    try { log('  publish: ' + execFileSync('node', ['tools/publish-cache.mjs'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').pop()); }
    catch (e) { log(`  publish failed: ${String(e.stderr || e.message).split('\n')[0]} — the next one retries`); }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, slugs.length) }, async () => {
    while (next < slugs.length) {
      const slug = slugs[next++];
      const entry = (state[slug] ||= {});
      try {
        const setup = await exampleSetup(slug, { leetcode });
        if (setup.skipped) { entry.skipped = setup.skipped; skipped++; log(`  – ${slug}: can't be tested on examples (${setup.skipped}) — stays a live translation`); saveState(); continue; }
        const problem = await problemData(slug);
        const file0 = read(join(CACHE, `${slug}.json`), null);
        for (const lang of langsToDo(file0, entry, runnable, problem.codeSnippets)) {
          let r = null, code = '';
          for (let attempt = 1; attempt <= MAX_TRIES && !(entry[lang]?.tries >= MAX_TRIES); attempt++) {
            const note = attempt > 1 && r ? retryNote(lang, r) : '';
            try { code = await withNote(note, () => client.translateSolution(file0.code.cpp, problem, lang)); transientStreak = 0; }
            catch (e) {
              const { isTransient } = await import('./prefill-lib.mjs');
              // an interrupted reply (the Mac slept, the connection dropped) is not the translation's fault
              if (isTransient(e) || /stopped answering|no reply|socket|ECONN|fetch failed/i.test(String(e.message))) { transientStreak++; log(`  ${slug} ${lang}: AI busy (${e.message.slice(0, 80)}) — later`); await new Promise(res => setTimeout(res, Math.min(300, 15 * transientStreak) * 1000)); break; }
              r = { failures: [{ error: `translation failed: ${e.message}` }] };
              entry[lang] = { ok: false, tries: (entry[lang]?.tries || 0) + 1, why: failureText(r), at: new Date().toISOString() };
              continue;
            }
            r = await runExamplesLang(slug, lang, code, { leetcode, setup, tools, snippet: problem.codeSnippets?.[lang] || '' });
            if (r.skipped) { entry[lang] = { ok: false, tries: MAX_TRIES, why: `skipped: ${r.skipped}`, at: new Date().toISOString() }; break; }
            entry[lang] = { ok: r.ok, tries: (entry[lang]?.tries || 0) + 1, why: r.ok ? '' : failureText(r), at: new Date().toISOString() };
            if (r.ok) break;
          }
          if (entry[lang]?.ok) {
            // re-read the file just before writing: the strict check may have written it meanwhile
            const file = read(join(CACHE, `${slug}.json`), null);
            if (!file || file.code?.cpp !== file0.code.cpp) { log(`  ${slug} ${lang}: the C++ changed meanwhile — not saved`); continue; }
            file.code[lang] = code;
            file.verified = { ...file.verified, langs: { ...(file.verified?.langs || {}), [lang]: { ok: true, examples: `${r.passed}/${r.total}`, at: new Date().toISOString().slice(0, 10) } } };
            writeAtomic(join(CACHE, `${slug}.json`), file);
            saved++; sinceUpload++;
            log(`  ✓ ${slug} ${lang}: ${r.passed}/${r.total} examples`);
          } else if (entry[lang]) { failed++; log(`  ✗ ${slug} ${lang}: ${entry[lang].why}`); }
        }
      } catch (e) {
        log(`  ${slug}: error ${e.message}`);
      }
      saveState();
      done++;
      if (done % 25 === 0) log(`progress: ${done}/${slugs.length} problems · ${saved} translations saved, ${failed} failed, ${skipped} untestable`);
      if (sinceUpload && Date.now() - lastPublish >= 60 * 60000) { sinceUpload = 0; lastPublish = Date.now(); publish(); }
    }
  }));
  log(`=== done: ${done} problems · ${saved} translations saved, ${failed} failed, ${skipped} untestable`);
  publish();
  stop();
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch(e => { log(`error: ${e.stack || e.message}`); process.exit(1); });
