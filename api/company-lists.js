// api/company-lists.js — "What does Amazon ask?": every company's problems,
// most asked first, from the bundled data/company-problems.json (built by
// data/build_company_data.py from liquidslr/leetcode-company-wise-problems,
// topped up with the 2022 hxu296 lists). Pure functions; the Companies tab
// (sidepanel/companies.js) draws them. No AI call, no server: free and instant.
//
// File: { source, builtAt, problems: [[slug, title, 'E'|'M'|'H'|'', premium 0/1], ...],
//         companies: { Amazon: [[problemIndex, freq 0-100 | null, recency, oldCount], ...] } }
//   recency: 0 last 30 days · 1 last 3 months · 2 last 6 months · 3 older · 4 only in the 2022 list
// The older format (rows [slug, title, timesReported, diff, premium]) is still read.

export const DIFFICULTY = { E: 'Easy', M: 'Medium', H: 'Hard' };

// The companies people look for first; the rest follow alphabetically
const POPULAR = ['Amazon', 'Google', 'Meta', 'Facebook', 'Microsoft', 'Apple', 'Bloomberg', 'Adobe', 'Uber', 'LinkedIn', 'Goldman Sachs', 'Oracle', 'TikTok', 'tiktok'];
// Shown names for the dataset's spellings (the data keeps the original keys)
const LABELS = { Facebook: 'Meta (Facebook)', tiktok: 'TikTok' };
export const companyLabel = name => LABELS[name] || name;

const isList = v => !!v && typeof v === 'object' && !Array.isArray(v) && v.companies && typeof v.companies === 'object';

// fetchFn: fetch;  url: chrome.runtime.getURL('data/company-problems.json')
// → the parsed file, or null (missing, unreadable) — the tab then says so
export async function loadCompanyLists({ fetchFn = fetch, url }) {
  try {
    const res = await fetchFn(url);
    if (!res.ok) return null;
    const doc = await res.json();
    return isList(doc) ? doc : null;
  } catch {
    return null;
  }
}

// → [{ name, label, count }] popular first, then A→Z
export function companyOptions(doc) {
  if (!isList(doc)) return [];
  const names = Object.keys(doc.companies).filter(n => Array.isArray(doc.companies[n]) && doc.companies[n].length);
  const rank = n => { const i = POPULAR.indexOf(n); return i < 0 ? POPULAR.length : i; };
  return names
    .sort((a, b) => rank(a) - rank(b) || companyLabel(a).localeCompare(companyLabel(b)))
    .map(name => ({ name, label: companyLabel(name), count: doc.companies[name].length }));
}

export const RECENCY = ['last 30 days', 'last 3 months', 'last 6 months', 'older', '2022 list'];
export const PERIODS = { '': 4, '6m': 2, '3m': 1, '30d': 0 };   // period filter → highest recency kept

// One company's rows as objects, in the file's order (most asked first).
// rank is the position in the FULL list, so filters don't renumber it.
// → { rank, slug, title, difficulty, premium, freq (0-100 or null), recency (0-4), times (2022 count) }
export function companyProblems(doc, company) {
  const rows = isList(doc) && Array.isArray(doc.companies[company]) ? doc.companies[company] : [];
  const problems = Array.isArray(doc?.problems) ? doc.problems : null;
  const out = [];
  for (const r of rows) {
    if (!Array.isArray(r)) continue;
    if (problems) {
      const [i, freq, recency, oldCount] = r;
      const p = problems[i];
      if (!Array.isArray(p) || !p[0]) continue;
      out.push({ rank: out.length + 1, slug: p[0], title: p[1] || p[0], difficulty: DIFFICULTY[p[2]] || '', premium: !!p[3],
                 freq: typeof freq === 'number' ? freq : null, recency: Number.isInteger(recency) ? recency : 3, times: Number(oldCount) || 0 });
    } else {
      const [slug, title, times, diff, premium] = r;
      if (!slug) continue;
      out.push({ rank: out.length + 1, slug, title: title || slug, difficulty: DIFFICULTY[diff] || '', premium: !!premium,
                 freq: null, recency: 4, times: Number(times) || 0 });
    }
  }
  return out;
}

// difficulty: '' (all) | 'Easy' | 'Medium' | 'Hard';  period: '' (all time) | '6m' | '3m' | '30d'
// solved: Set of solved slugs; hideSolved / hidePremium: booleans
export function filterProblems(list, { difficulty = '', period = '', hideSolved = false, hidePremium = false, solved = new Set() } = {}) {
  const maxRecency = PERIODS[period] ?? 4;
  return list.filter(p =>
    (!difficulty || p.difficulty === difficulty) &&
    p.recency <= maxRecency &&
    (!hideSolved || !solved.has(p.slug)) &&
    (!hidePremium || !p.premium));
}

// Solved slugs from the panel's stats ({ problems: { slug: { solved } } }).
// Entries from before solve detection have no flag and count as solved.
export function solvedSlugs(stats) {
  const out = new Set();
  for (const [slug, p] of Object.entries(stats?.problems || {})) if (p && p.solved !== false) out.add(slug);
  return out;
}

// Progress on a company's list: { solved, total }, and within the top N
export function progress(list, solved, top = 0) {
  const part = top ? list.slice(0, top) : list;
  return { solved: part.filter(p => solved.has(p.slug)).length, total: part.length };
}

// A random unsolved, free problem from the top N, or null when all are done
export function pickNext(list, solved, { top = 50, random = Math.random } = {}) {
  const pool = list.slice(0, top).filter(p => !solved.has(p.slug) && !p.premium);
  return pool.length ? pool[Math.floor(random() * pool.length)] : null;
}

// ── CSV report: one company's problems, what you solved and how ──
// rows: companyProblems() output (already filtered); solved: Set of slugs;
// mine: stats.problems from LeetHint (score, date); onLeetCode: Set solved on LeetCode itself
export const COMPANY_CSV_COLUMNS = ['Rank', 'Problem', 'Difficulty', 'Frequency (0-100)', 'Last asked', 'Premium',
  'Solved', 'Solved via', 'Your score', 'Solved on', 'Link'];
const cell = v => {
  const s = v === null || v === undefined ? '' : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;               // no spreadsheet formulas
  return /[",\n\r]/.test(safe) || safe !== s ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export function buildCompanyCsv(rows, { solved = new Set(), mine = {}, onLeetCode = new Set() } = {}) {
  const lines = rows.map(p => {
    const m = mine[p.slug];
    const isSolved = solved.has(p.slug);                       // the same ✓ as the list
    const viaLeetHint = isSolved && m?.solved === true;         // LeetHint saw the Accepted
    return [p.rank, p.title, p.difficulty || '', p.freq != null ? Math.round(p.freq) : '',
      RECENCY[p.recency] || '', p.premium ? 'Yes' : 'No', isSolved ? 'Yes' : 'No',
      !isSolved ? '' : viaLeetHint ? 'LeetHint' : 'LeetCode',
      viaLeetHint && m.score != null ? m.score : '', viaLeetHint ? m.solvedOn || '' : '',
      `https://leetcode.com/problems/${p.slug}/`].map(cell).join(',');
  });
  return '﻿' + [COMPANY_CSV_COLUMNS.join(','), ...lines].join('\r\n') + '\r\n';   // BOM: Excel reads UTF-8
}
