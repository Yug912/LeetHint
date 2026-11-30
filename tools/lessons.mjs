#!/usr/bin/env node
// tools/lessons.mjs — learn from every CONFIRMED wrong hint (Feature 6).
//
// When tools/strict-check.mjs confirms a user report (or a re-check of a
// similar problem finds the same kind of bug), the failure is recorded here
// with its type, and the pipeline uses it:
//   1. the pre-fill prompt gets a rule for each type seen at least RULE_AFTER
//      times ("sums can pass 2^31-1: use long long…"), so new hints avoid it;
//   2. every stress test is told to cover the types seen so far (maximum
//      values, single element, …);
//   3. live problems like the broken one (same pattern + a shared topic tag)
//      are queued for the strict check, to catch the same bug elsewhere.
//
//   node tools/lessons.mjs            # summary → stdout and logs/lessons.md
//
// Data: data/lessons.json { entries: [{ slug, type, why, note, at, source }] },
//       data/recheck-queue.json { slug: { because, type, at } }

import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, renameSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { canonicalPattern } from '../shared/patterns.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const LESSONS = join(ROOT, 'data', 'lessons.json');
export const RECHECK = join(ROOT, 'data', 'recheck-queue.json');
const CACHE = join(ROOT, 'cache-site', 'cache');
export const RULE_AFTER = 2;        // a type becomes a prompt rule after this many confirmed cases
export const SIMILAR_MAX = 8;       // similar live problems queued per confirmed failure

// type → what to tell the model that writes the solution, and the stress-test writer
export const TYPES = {
  overflow:      { label: 'Integer overflow',
                   rule: 'Sums, products and counts can pass 2^31-1: use long long (and 1LL * a * b) wherever values are added or multiplied; check the largest values in the constraints.',
                   test: 'values and sizes at the MAXIMUM the constraints allow, so sums and products overflow 32-bit int' },
  tle:           { label: 'Too slow (TLE)',
                   rule: 'Check the time complexity against the LARGEST constraints (n up to 1e5 needs O(n log n) or better): no hidden quadratic loops, repeated string/vector copies, or erase/insert in the middle inside a loop.',
                   test: 'a worst-case input at the maximum size that makes slow approaches time out' },
  'not-optimal': { label: 'Not the optimal approach',
                   rule: 'Use the approach the constraints call for (the optimal one), not a simpler slower one that only works on small inputs.',
                   test: 'the largest inputs the constraints allow' },
  crash:         { label: 'Crash / out of bounds',
                   rule: 'Keep every index in bounds (i+1, i-1, mid+1, mid-1, empty containers), never dereference a null pointer, and avoid recursion that can go 1e5 deep.',
                   test: 'boundary inputs: smallest sizes, indices at both ends, deep or degenerate structures (a single chain)' },
  'edge-empty':  { label: 'Empty / zero input',
                   rule: 'Handle empty inputs and zero values whenever the constraints allow them.',
                   test: 'empty inputs and zero values whenever the constraints allow them' },
  'edge-single': { label: 'Single element',
                   rule: 'Handle a single element / n = 1 (no neighbours, no pairs, loop bodies that never run).',
                   test: 'inputs with exactly one element' },
  duplicates:    { label: 'Duplicates / equal values',
                   rule: 'Handle duplicate and equal values (ties, repeated keys, all elements equal).',
                   test: 'many duplicates and all-equal inputs' },
  negative:      { label: 'Negative numbers / zero',
                   rule: 'Handle negative numbers and zero (signs in division and modulo, max/min starting values).',
                   test: 'negative numbers and zeros' },
  compile:       { label: 'Compile error',
                   rule: "Use exactly LeetCode's class and method signature, only standard headers, and no main().",
                   test: '' },
  'wrong-answer':{ label: 'Wrong answer (logic)',
                   rule: 'Before answering, trace the solution by hand on every example and on one tricky small case of your own.',
                   test: 'many small random inputs compared against the brute force' },
  hint:          { label: 'Hint text wrong or misleading',
                   rule: 'Every hint must agree with the final solution, and each hint must not reveal more than its level allows.',
                   test: '' }
};

// A confirmed failure → its type. why: what the strict check found; note: what
// the user pasted; reason: the report reason; tle: the check timed out
export function classifyFailure({ why = '', note = '', reason = '', tle = false } = {}) {
  const w = String(why), all = `${why}\n${note}`;
  if (reason === 'wrong_hint') return 'hint';
  if (/^not optimal/i.test(w)) return 'not-optimal';
  if (tle || /time limit|timed out|too slow|\bTLE\b/i.test(all)) return 'tle';
  // integer overflow (not a buffer/stack overflow, which is a crash)
  if (/integer overflow|2\^31|2147483647|-2147483648|int32|long long|overflows? (int|32)/i.test(all)) return 'overflow';
  if (/compile error|does not compile|no matching function|error: (expected|use of undeclared|unknown type)/i.test(all)) return 'compile';
  if (/AddressSanitizer|heap-buffer|stack-buffer|segmentation|SEGV|out of (bounds|range)|null pointer|runtime error|stack overflow/i.test(all)) return 'crash';
  // a wrong answer: was the failing input an edge case?
  const input = (all.match(/input[^\n]*/i)?.[0] || '') + ' ' + w;
  if (/=\s*\[\s*\]|=\s*""|\bn\s*=\s*0\b|\bempty\b/i.test(input)) return 'edge-empty';
  if (/=\s*\[\s*-?\d+\s*\](?!\s*,\s*\[)|\bn\s*=\s*1\b|single element/i.test(input)) return 'edge-single';
  if (/-\d/.test(input) && /negative|-\d/.test(w + note)) return 'negative';
  if (/duplicate|all equal|same value/i.test(all)) return 'duplicates';
  return 'wrong-answer';
}

const read = (path, fallback) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; } };
const write = (path, data) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path + '.tmp', JSON.stringify(data, null, 1) + '\n'); renameSync(path + '.tmp', path); };

// How many confirmed cases of each type
export function typeCounts(entries = []) {
  const counts = {};
  for (const e of entries) counts[e.type] = (counts[e.type] || 0) + 1;
  return counts;
}

// Pre-fill prompt: one rule per type seen RULE_AFTER+ times, most frequent first
export function promptRules(entries = [], { min = RULE_AFTER, max = 6 } = {}) {
  const counts = typeCounts(entries);
  const types = Object.keys(counts).filter(t => counts[t] >= min && TYPES[t]?.rule).sort((a, b) => counts[b] - counts[a]).slice(0, max);
  if (!types.length) return '';
  return 'MISTAKES FOUND IN EARLIER SOLUTIONS (confirmed by tests). Avoid them:\n' + types.map(t => `- ${TYPES[t].rule}`).join('\n');
}

// Stress tests: cover every kind of bug confirmed so far (one is enough here)
export function testFocus(entries = [], { max = 6 } = {}) {
  const counts = typeCounts(entries);
  const types = Object.keys(counts).filter(t => TYPES[t]?.test).sort((a, b) => counts[b] - counts[a]).slice(0, max);
  if (!types.length) return '';
  return `\nBUGS ALREADY FOUND IN OTHER SOLUTIONS (make sure your cases cover these whenever they are valid inputs):\n${types.map(t => `- ${TYPES[t].test}`).join('\n')}\n`;
}

// Live problems like `file`: the same pattern family (Hash Map, DP, Sliding
// Window…), closest pattern wording first. files: [{ slug, pattern, topicTags }]
const words = p => new Set(String(p || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2));
export function similarProblems(file, files, max = SIMILAR_MAX) {
  const family = canonicalPattern(file?.pattern);
  if (!family) return [];
  const mine = words(file.pattern);
  const tags = new Set((file.topicTags || []).map(t => String(t).toLowerCase()));
  return files
    .filter(f => f.slug !== file.slug && canonicalPattern(f.pattern) === family &&
                 (!tags.size || !(f.topicTags || []).length || f.topicTags.some(t => tags.has(String(t).toLowerCase()))))
    .map(f => ({ slug: f.slug, score: [...words(f.pattern)].filter(w => mine.has(w)).length }))
    .sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug))
    .slice(0, max)
    .map(f => f.slug);
}

// Record a confirmed failure; queue similar live problems once per (slug, type)
export function recordLesson({ slug, why = '', note = '', reason = '', tle = false, source = 'report' }, { now = new Date(), listFiles = liveFiles, queueSimilar = true } = {}) {
  const type = classifyFailure({ why, note, reason, tle });
  const data = read(LESSONS, { entries: [] });
  if (!data.entries.some(e => e.slug === slug && e.type === type && e.why === why)) {
    data.entries.push({ slug, type, why: String(why).slice(0, 300), note: String(note).slice(0, 300), at: now.toISOString(), source });
    data.updatedAt = now.toISOString();
    write(LESSONS, data);
  }
  // Same kind of bug elsewhere? Re-check the most similar live problems
  let queued = [];
  if (queueSimilar && type !== 'hint' && type !== 'compile') {
    const files = listFiles();
    const me = files.find(f => f.slug === slug);
    const queue = read(RECHECK, {});
    queued = similarProblems(me, files).filter(s => !queue[s]);
    for (const s of queued) queue[s] = { because: slug, type, at: now.toISOString() };
    if (queued.length) write(RECHECK, queue);
  }
  return { type, queued };
}

// { slug, pattern, topicTags } of every local hint file
export function liveFiles() {
  if (!existsSync(CACHE)) return [];
  return readdirSync(CACHE).filter(n => /^[a-z0-9-]+\.json$/.test(n)).map(n => {
    const f = read(join(CACHE, n), {});
    return { slug: n.slice(0, -5), pattern: f.pattern || f.hints?.pattern || '', topicTags: f.topicTags || [] };
  });
}

export const loadLessons = () => read(LESSONS, { entries: [] }).entries || [];
export const loadRecheckQueue = () => read(RECHECK, {});
export function dropFromRecheck(slug) {
  const q = read(RECHECK, {});
  if (q[slug]) { delete q[slug]; write(RECHECK, q); }
}

// ── summary ──
export function summary(entries = loadLessons(), queue = loadRecheckQueue()) {
  const counts = typeCounts(entries);
  const lines = ['# What LeetHint learned from wrong hints', ''];
  if (!entries.length) lines.push('No confirmed wrong hints yet.');
  else {
    lines.push(`${entries.length} confirmed wrong hint(s).`, '', '| Type of mistake | Cases | Prompt rule active |', '|---|---|---|');
    for (const t of Object.keys(counts).sort((a, b) => counts[b] - counts[a])) {
      lines.push(`| ${TYPES[t]?.label || t} | ${counts[t]} | ${counts[t] >= RULE_AFTER && TYPES[t]?.rule ? 'yes' : `after ${RULE_AFTER}`} |`);
    }
    lines.push('', '## Latest', '');
    for (const e of entries.slice(-10).reverse()) lines.push(`- ${e.at.slice(0, 10)} **${e.slug}**: ${TYPES[e.type]?.label || e.type}. ${e.why}`);
  }
  const waiting = Object.keys(queue);
  lines.push('', `## Re-check queue: ${waiting.length} similar problem(s)`, '');
  for (const s of waiting.slice(0, 20)) lines.push(`- ${s} (like ${queue[s].because}: ${TYPES[queue[s].type]?.label || queue[s].type})`);
  const rules = promptRules(entries);
  lines.push('', '## Added to the pre-fill prompt', '', rules ? '```\n' + rules + '\n```' : `(none yet: a type needs ${RULE_AFTER} confirmed cases)`);
  return lines.join('\n') + '\n';
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const text = summary();
  mkdirSync(join(ROOT, 'logs'), { recursive: true });
  writeFileSync(join(ROOT, 'logs', 'lessons.md'), text);
  console.log(text);
}
