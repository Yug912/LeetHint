#!/usr/bin/env node
// tools/check-pitfalls.mjs — accuracy first for Hint 4's pitfall examples. No AI.
//
// Hint 4 lists pitfalls as blocks like
//   **Title** - why it is tricky.
//   `Input: nums = [1,2]` → `Expected: 3`
//   ⚠️ Bug: <the mistake> → returns 2
// An audit found two kinds of false statements in them:
//   (a) a wrong "Expected" — checked here by running the VERIFIED solution on the
//       input; a block whose expected answer is wrong is removed;
//   (c) a wrong "→ returns X" claim about the buggy code — it can't be checked
//       without writing the bug, so that claim is dropped and the mistake itself kept.
// Only files whose Hint 4 still has at least one block are kept as they are;
// a Hint 4 left empty is reported (the file then needs a new Hint 4).
//
//   node tools/check-pitfalls.mjs [--only slug] [--dry-run] [--concurrency 4] [--skip-file logs/regen-notes.json]

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { buildProgram, cppType, normalise, sameAnswer, ANY_ORDER } from './examples.mjs';
import { htmlToText } from '../shared/html-text.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, 'cache-site', 'cache');
const run = promisify(execFile);

// (c) "⚠️ Bug: <mistake> → returns X" → "⚠️ Bug: <mistake>"
export function dropBugClaim(block) {
  return block.split('\n').map(line => {
    const i = line.indexOf('Bug:');
    if (i < 0) return line;
    const rest = line.slice(i);
    const m = /\s(→|->|⇒)\s/.exec(rest);
    if (!m) return line;
    return (line.slice(0, i) + rest.slice(0, m.index)).replace(/[\s,;:—-]+$/, '') + '.';
  }).join('\n').replace(/\.\.$/m, '.');
}

// Split "a = [1,2], b = "x", 3" at top-level commas
function splitTop(s) {
  const out = []; let depth = 0, q = '', cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === '\\') { cur += s[++i] || ''; continue; } if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if ('[{('.includes(c)) depth++;
    if (']})'.includes(c)) depth--;
    if (c === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const parseJson = s => { try { return { ok: true, v: JSON.parse(s) }; } catch { return { ok: false }; } };

// "nums = [1,2], k = 3" | "[1,2], 3" → args in the order of meta.params, or null
export function parseInput(text, params) {
  const parts = splitTop(text.trim());
  if (parts.length !== params.length) return null;
  const named = parts.map(p => /^([A-Za-z_]\w*)\s*=\s*([\s\S]+)$/.exec(p));
  const args = new Array(params.length);
  for (let i = 0; i < parts.length; i++) {
    const m = named[i];
    const idx = m ? params.findIndex(p => p.name === m[1]) : i;
    if (idx < 0 || args[idx] !== undefined) return null;
    const j = parseJson(m ? m[2].trim() : parts[i]);
    if (!j.ok) return null;
    args[idx] = j.v;
  }
  return args.some(a => a === undefined) ? null : args;
}

// The pitfall blocks of Hint 4 → [{ text, input, expected }]
export function blocksOf(hint4) {
  return String(hint4 || '').split(/\n\s*\n/).map(text => {
    const inp = /Input:\s*([\s\S]*?)`?\s*(?:→|->)\s*`?\s*Expected:/.exec(text);
    const exp = /Expected:\s*([^`\n]*)/.exec(text);
    return { text, input: inp ? inp[1].replace(/^`|`$/g, '').trim() : null, expected: exp ? exp[1].trim() : null };
  });
}

async function leetcodeMeta(slug, leetcode) {
  const q = (await leetcode(`query q($s: String!) { question(titleSlug: $s) { metaData content } }`, { s: slug })).question;
  if (!q?.metaData) return null;
  try { return { meta: JSON.parse(q.metaData), statement: htmlToText(q.content || '') }; } catch { return null; }
}

const WORK = join(tmpdir(), 'leethint-pitfalls');

// → { checked, wrong: [block index], skipped: reason }
export async function checkFile(slug, file, leetcode) {
  const blocks = blocksOf(file.hints[3]);
  const info = await leetcodeMeta(slug, leetcode);
  if (!info) return { skipped: 'no metadata' };
  const { meta, statement } = info;
  if (!meta.name || !meta.params || !meta.return || meta.return.type === 'void' || meta.manual || meta.systemdesign || meta.classname) return { skipped: 'design / in-place / custom judge' };
  if (/return any|any of them|any valid|any such|any order/i.test(statement) && !ANY_ORDER[slug]) return { skipped: 'several answers are valid' };
  try { cppType(meta.return.type); meta.params.forEach(p => cppType(p.type)); } catch { return { skipped: 'unsupported type' }; }
  const cases = [];
  blocks.forEach((b, i) => {
    if (!b.input || b.expected == null) return;
    const args = parseInput(b.input, meta.params);
    const exp = parseJson(b.expected.replace(/\s*\(.*\)\s*$/, ''));
    if (args && exp.ok) cases.push({ i, args, expected: exp.v });
  });
  if (!cases.length) return { skipped: 'no readable example' };
  let program;
  try { program = buildProgram(file.code.cpp, meta, cases.map(c => c.args)); } catch (e) { return { skipped: e.message }; }
  mkdirSync(WORK, { recursive: true });
  const src = join(WORK, `${slug}.cpp`), bin = join(WORK, slug);
  writeFileSync(src, program);
  try { await run(process.env.CXX || 'clang++', ['-std=c++17', '-O1', '-w', '-I', join(ROOT, 'tools/cpp'), src, '-o', bin], { timeout: 120000 }); }
  catch { return { skipped: 'did not compile with these inputs' }; }
  let out;
  try { out = (await run(bin, [], { timeout: 10000, maxBuffer: 1 << 22 })).stdout.trim().split('\n'); }
  catch { return { skipped: 'did not run (input outside the constraints?)' }; }
  const mode = ANY_ORDER[slug] || (/in any order/i.test(statement) ? 'deep' : undefined);
  const wrong = [];
  cases.forEach((c, k) => {
    const got = parseJson(out[k] ?? '');
    if (!got.ok) return;
    if (!sameAnswer(normalise(got.v, mode), normalise(c.expected, mode))) wrong.push({ i: c.i, expected: c.expected, got: got.v });
  });
  return { checked: cases.length, wrong };
}

async function main() {
  const argv = process.argv.slice(2);
  const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
  const dry = argv.includes('--dry-run');
  const only = argv.flatMap((a, i) => (a === '--only' ? [argv[i + 1]] : []));
  const conc = Number(opt('--concurrency', 4));
  const skipFile = opt('--skip-file', '');
  const skip = new Set(skipFile && existsSync(skipFile) ? Object.keys(JSON.parse(readFileSync(skipFile, 'utf8'))) : []);
  const { leetcode } = await import('./prefill.mjs');
  const slugs = (only.length ? only : readdirSync(CACHE).filter(n => /^[a-z0-9-]+\.json$/.test(n)).map(n => n.slice(0, -5))).filter(s => !skip.has(s));
  const report = { files: 0, checkedFiles: 0, examples: 0, removed: [], claimsDropped: 0, emptied: [], skipped: {} };
  let next = 0;
  await Promise.all(Array.from({ length: conc }, async () => {
    while (next < slugs.length) {
      const slug = slugs[next++];
      const path = join(CACHE, `${slug}.json`);
      let file;
      try { file = JSON.parse(readFileSync(path, 'utf8')); } catch { continue; }
      if (!Array.isArray(file.hints) || !file.code?.cpp) continue;
      report.files++;
      let r;
      try { r = await checkFile(slug, file, leetcode); } catch (e) { r = { skipped: e.message.slice(0, 60) }; }
      if (r.skipped) report.skipped[r.skipped] = (report.skipped[r.skipped] || 0) + 1;
      else { report.checkedFiles++; report.examples += r.checked; }
      const blocks = blocksOf(file.hints[3]);
      const wrong = new Set((r.wrong || []).map(w => w.i));
      for (const w of r.wrong || []) report.removed.push(`${slug}: "${blocks[w.i].text.split('\n')[0].slice(0, 60)}" expected ${JSON.stringify(w.expected).slice(0, 40)} but the verified solution gives ${JSON.stringify(w.got).slice(0, 40)}`);
      const kept = blocks.filter((b, i) => !wrong.has(i)).map(b => {
        const d = dropBugClaim(b.text);
        if (d !== b.text) report.claimsDropped++;
        return d;
      });
      if (!kept.some(b => b.trim())) { report.emptied.push(slug); continue; }   // never leave Hint 4 empty: reported instead
      const hint4 = kept.join('\n\n').trim();
      if (hint4 === file.hints[3] || dry) continue;
      // Re-read just before writing: another job (the strict check) may have updated the file
      const now = JSON.parse(readFileSync(path, 'utf8'));
      if (now.hints?.[3] !== file.hints[3]) continue;
      now.hints[3] = hint4;
      writeFileSync(path + '.tmp', JSON.stringify(now, null, 2) + '\n');
      renameSync(path + '.tmp', path);
    }
  }));
  mkdirSync(join(ROOT, 'logs'), { recursive: true });
  writeFileSync(join(ROOT, 'logs', 'pitfalls-report.json'), JSON.stringify(report, null, 1));
  console.log(`Files ${report.files} · solution run on the examples of ${report.checkedFiles} (${report.examples} examples)`);
  console.log(`Pitfalls removed (wrong expected answer): ${report.removed.length} · "→ returns …" claims dropped: ${report.claimsDropped} · Hint 4 would be empty (left as is): ${report.emptied.length}`);
  console.log('Not run:', JSON.stringify(report.skipped));
  report.removed.slice(0, 15).forEach(l => console.log('  - ' + l));
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch(e => { console.error(e); process.exit(1); });
