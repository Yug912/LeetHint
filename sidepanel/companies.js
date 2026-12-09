// sidepanel/companies.js — the Companies tab: pick a company, see the problems
// it asks most (most reported first), filter by difficulty, hide solved or
// Premium ones, and open any of them. Data: api/company-lists.js.
// Every storage call is wrapped: a failure only forgets the last choice.

import { loadCompanyLists, companyOptions, companyProblems, filterProblems, progress, pickNext, RECENCY, buildCompanyCsv } from '../api/company-lists.js';

const PAGE = 50;          // rows shown at first and per "Show more"
const TOP = 50;           // "top 50" progress and the practise button
const PREFS_KEY = 'companyListPrefs';

const $ = id => document.getElementById(id);
let el = null;
let doc = null;
let ctx = null;
let prefs = { company: 'Amazon', difficulty: '', period: '', hideSolved: false, hidePremium: false };
let shown = PAGE;
let solved = new Set();
let mine = {};            // stats.problems (LeetHint score + date)
let onLeetCodeSet = new Set();
let lcKnown = false;      // LeetCode's list has been read at least once

export async function initCompanies(context) {
  ctx = context;
  el = {
    company: $('co-company'), diffs: [...document.querySelectorAll('#co-difficulty button')], periods: [...document.querySelectorAll('#co-period button')],
    hideSolved: $('co-hide-solved'), hidePremium: $('co-hide-premium'),
    progressText: $('co-progress-text'), barFill: $('co-bar-fill'),
    next: $('co-next'), download: $('co-download-csv'), reportNote: $('co-report-note'), list: $('co-list'), more: $('co-more'), source: $('co-source'), empty: $('co-empty')
  };
  if (!el.company || !el.list) return;

  try {
    const saved = (await chrome.storage.local.get(PREFS_KEY))[PREFS_KEY];
    if (saved && typeof saved === 'object') prefs = { ...prefs, ...saved };
  } catch { /* keep defaults */ }

  el.company.addEventListener('change', () => { prefs.company = el.company.value; shown = PAGE; savePrefs(); render(); });
  el.diffs.forEach(b => b.addEventListener('click', () => { prefs.difficulty = b.dataset.diff; shown = PAGE; savePrefs(); render(); }));
  el.periods.forEach(b => b.addEventListener('click', () => { prefs.period = b.dataset.period; shown = PAGE; savePrefs(); render(); }));
  el.hideSolved.addEventListener('change', () => { prefs.hideSolved = el.hideSolved.checked; shown = PAGE; savePrefs(); render(); });
  el.hidePremium.addEventListener('change', () => { prefs.hidePremium = el.hidePremium.checked; shown = PAGE; savePrefs(); render(); });
  el.more.addEventListener('click', () => { shown += PAGE; render(); });
  el.download?.addEventListener('click', downloadCsv);
  // A solve recorded while the panel is open (stats, or the LeetCode list) → tick it at once
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !doc) return;
      if (changes.stats) mine = changes.stats.newValue?.problems || {};
      const lc = changes.leetcodeSolved?.newValue;
      if (lc?.at) setSolved(new Set(lc.slugs || []));
      else if (changes.stats && !lcKnown) setSolved(null);
      if (changes.stats || lc) render();
    });
  } catch {}
  // Back to the panel (e.g. after solving on LeetCode) → re-read what's solved
  window.addEventListener('focus', () => { if (doc && el.list?.offsetParent) renderCompanies(); });
  el.next.addEventListener('click', () => {
    const p = pickNext(companyProblems(doc, prefs.company), solved, { top: TOP });
    if (p) open(p.slug);
    else ctx.showToast?.(`You've solved every free problem in ${el.company.selectedOptions[0]?.textContent || 'this'} top ${TOP}. 🎉`);
  });
}

// Called each time the tab opens: loads the file once, re-reads what's solved
export async function renderCompanies() {
  if (!el?.list) return;
  if (!doc) {
    doc = await loadCompanyLists({ url: chrome.runtime.getURL('data/company-problems.json') });
    if (!doc) { el.empty.hidden = false; el.empty.textContent = 'Company lists could not be loaded. Reload the extension and try again.'; return; }
    fillCompanies();
  }
  try { mine = (await chrome.storage.local.get('stats')).stats?.problems || {}; } catch { mine = {}; }
  // Show the last known list at once, then LeetCode's fresh one
  let saved = null;
  try { saved = (await chrome.storage.local.get(LC_SOLVED_KEY))[LC_SOLVED_KEY]; } catch {}
  setSolved(saved?.at ? new Set(saved.slugs || []) : null);
  render();
  const fresh = await solvedOnLeetCode();
  if (fresh) { setSolved(fresh); render(); }
}

// ✓ = Accepted on LeetCode (the real record, read with your own session). Only
// when LeetCode has never been read (no LeetCode tab open yet, or signed out)
// are LeetHint's own detected Accepted solves used instead.
function setSolved(onLeetCode) {
  onLeetCodeSet = onLeetCode || new Set();
  lcKnown = !!onLeetCode;
  solved = onLeetCode ? new Set(onLeetCode) : detectedSolves(mine);
}
const detectedSolves = problems => new Set(Object.entries(problems).filter(([, p]) => p?.solved === true).map(([s]) => s));

// Problems the user has Accepted on LeetCode, read through an open LeetCode
// problem tab (the content script, with the user's own session). Saved with the
// LeetCode username: reused for 2 minutes only while that SAME account is signed in.
// Signed out → no ticks (another person's solves are never shown). With no
// LeetCode tab open, the last list read is used.
const LC_SOLVED_KEY = 'leetcodeSolved';
const LC_FRESH_MS = 2 * 60000;
const SIGNED_OUT = { slugs: [], signedOut: true };
// → Set of slugs (empty when signed out), or null when LeetCode has never been read
async function solvedOnLeetCode() {
  let saved = null;
  try { saved = (await chrome.storage.local.get(LC_SOLVED_KEY))[LC_SOLVED_KEY]; } catch {}
  const keep = async v => { try { await chrome.storage.local.set({ [LC_SOLVED_KEY]: { ...v, at: Date.now() } }); } catch {} return new Set(v.slugs || []); };
  try {
    // Any LeetCode tab will do (problem page, problem list, profile…); problem tabs first
    const tabs = (await chrome.tabs.query({ url: 'https://leetcode.com/*' }))
      .sort((a, b) => (b.url || '').includes('/problems/') - (a.url || '').includes('/problems/'));
    for (const tab of tabs) {
      // The content script answers on problem pages; after an extension reload (tab not
      // refreshed) or on other LeetCode pages it can't, so read in the tab directly instead
      const ask = async whoOnly => {
        const r = await chrome.tabs.sendMessage(tab.id, { type: 'GET_SOLVED_ON_LEETCODE', whoOnly }).catch(() => null);
        if (r?.success) return r;
        try {
          const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readSolvedInTab, args: [whoOnly] });
          return res?.result || null;
        } catch { return null; }
      };
      const who = await ask(true);
      if (!who?.success) continue;
      if (who.signedOut) return keep(SIGNED_OUT);
      // Same account and read moments ago → no need to read the whole list again
      if (saved?.at && saved.user === who.user && Date.now() - saved.at < LC_FRESH_MS) return new Set(saved.slugs || []);
      const r = await ask(false);
      if (r?.signedOut) return keep(SIGNED_OUT);
      if (r?.success && r.slugs) return keep({ user: r.user, slugs: r.slugs });
    }
  } catch {}
  return saved?.at ? new Set(saved.slugs || []) : null;
}

// Runs inside a leetcode.com tab (self-contained: injected with chrome.scripting).
// Same answer shape as the content script's GET_SOLVED_ON_LEETCODE.
async function readSolvedInTab(whoOnly) {
  const csrf = (document.cookie.match(/csrftoken=([^;]+)/) || [])[1] || '';
  const gql = async (query, variables) => {
    const res = await fetch('/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-csrftoken': csrf },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(8000)
    });
    return res.ok ? (await res.json())?.data : null;
  };
  try {
    const status = (await gql('query { userStatus { isSignedIn username } }'))?.userStatus;
    if (!status) return { success: false };
    if (!status.isSignedIn) return { success: true, signedOut: true, slugs: [] };
    const user = String(status.username || '');
    if (whoOnly) return { success: true, user };
    const query = `query solved($skip: Int, $limit: Int, $filters: QuestionListFilterInput) {
      questionList(categorySlug: "", limit: $limit, skip: $skip, filters: $filters) { totalNum data { titleSlug } }
    }`;
    const slugs = [];
    for (let skip = 0, page = 0; page < 80; page++) {
      const list = (await gql(query, { skip, limit: 100, filters: { status: 'AC' } }))?.questionList;
      if (!list) return { success: false };
      for (const q of list.data || []) slugs.push(q.titleSlug);
      skip += (list.data || []).length;
      if (!list.data?.length || skip >= list.totalNum) break;
    }
    return { success: true, user, slugs };
  } catch { return { success: false }; }
}

function fillCompanies() {
  const options = companyOptions(doc);
  el.company.innerHTML = '';
  for (const o of options) {
    const opt = document.createElement('option');
    opt.value = o.name;
    opt.textContent = `${o.label} (${Number(o.count).toLocaleString()} problems)`;   // "Amazon (2015)" alone read like a year
    el.company.appendChild(opt);
  }
  if (!options.some(o => o.name === prefs.company)) prefs.company = options[0]?.name || '';
  el.company.value = prefs.company;
  el.source.textContent = doc.problems
    ? `Ranked by how often each problem comes up in that company's interviews (frequency 0–100). Data: github.com/liquidslr/leetcode-company-wise-problems (thank you!), updated ${doc.source.match(/\((\d{4}-\d{2})/)?.[1] || 'recently'}. Community data — it can miss questions.`
    : `Ranked by how often each problem was reported in that company's interviews. Community data (${doc.source}); older lists can miss recent questions.`;
}

function render() {
  const all = companyProblems(doc, prefs.company);
  const rows = filterProblems(all, { ...prefs, solved });

  el.company.value = prefs.company;
  el.diffs.forEach(b => b.classList.toggle('active', b.dataset.diff === prefs.difficulty));
  el.periods.forEach(b => b.classList.toggle('active', b.dataset.period === (prefs.period || '')));
  el.hideSolved.checked = !!prefs.hideSolved;
  el.hidePremium.checked = !!prefs.hidePremium;

  const top = progress(all, solved, TOP);
  const whole = progress(all, solved);
  // Two separate chips: the top 50, and the whole list
  const chip = (label, solvedN, total) => {
    const c = document.createElement('span');
    c.className = 'co-stat';
    const l = document.createElement('span');
    l.className = 'co-stat-label';
    l.textContent = label;
    const v = document.createElement('span');
    v.className = 'co-stat-value';
    v.textContent = `${solvedN.toLocaleString()} / ${total.toLocaleString()}`;
    c.append(l, v, ' solved');
    return c;
  };
  el.progressText.replaceChildren(chip(`Top ${top.total}`, top.solved, top.total), chip('All', whole.solved, whole.total));
  el.barFill.style.width = `${top.total ? Math.round(top.solved / top.total * 100) : 0}%`;

  const maxFreq = Math.max(1, ...all.map(p => p.freq || 0));
  const maxTimes = Math.max(1, ...all.map(p => p.times || 0));
  el.list.innerHTML = '';
  rows.slice(0, shown).forEach(p => el.list.appendChild(row(p, maxFreq, maxTimes)));
  el.empty.hidden = rows.length > 0;
  el.empty.textContent = prefs.period ? 'No problems from this company in that period — try a longer one.' : 'No problems match these filters.';
  el.more.hidden = rows.length <= shown;
  el.more.textContent = `Show more (${rows.length - shown} left)`;
}

// The list as it is filtered now (every row, not just the ones shown) → a CSV file
function downloadCsv() {
  if (!doc) return;
  const rows = filterProblems(companyProblems(doc, prefs.company), { ...prefs, solved });
  if (!rows.length) { ctx.showToast?.('Nothing to download: no problems match these filters.'); return; }
  const csv = buildCompanyCsv(rows, { solved, mine, onLeetCode: onLeetCodeSet });
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  const name = prefs.company.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'company';
  const filters = [prefs.difficulty, { '6m': '6-months', '3m': '3-months', '30d': '30-days' }[prefs.period], prefs.hideSolved && 'unsolved', prefs.hidePremium && 'free'].filter(Boolean);
  a.href = url;
  a.download = `leethint-${name}${filters.length ? '-' + filters.join('-').toLowerCase() : ''}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  const done = rows.filter(p => solved.has(p.slug)).length;
  if (el.reportNote) el.reportNote.textContent = `Downloaded ${rows.length.toLocaleString()} problems (${done} solved).`;
}

// Built with textContent (not innerHTML) — titles come from a data file
function row(p, maxFreq, maxTimes) {
  const li = document.createElement('li');
  li.className = 'revision-item co-item' + (solved.has(p.slug) ? ' co-solved' : '');

  const rank = document.createElement('span');
  rank.className = 'co-rank';
  rank.textContent = p.rank;

  const info = document.createElement('div');
  info.className = 'revision-info';
  const link = document.createElement('a');
  link.className = 'revision-title';
  link.href = `https://leetcode.com/problems/${p.slug}/`;
  link.textContent = `${p.title}${p.premium ? ' 🔒' : ''}`;
  if (solved.has(p.slug)) {
    // A small green ✓, not one in the title's own colour (hard to tell apart)
    const tick = document.createElement('span');
    tick.className = 'co-check';
    tick.textContent = '✓';
    tick.setAttribute('aria-label', 'Solved');
    tick.title = 'Solved on LeetCode';
    link.prepend(tick);
  }
  link.title = p.premium ? `${p.title} (LeetCode Premium)` : p.title;
  link.addEventListener('click', e => { e.preventDefault(); open(p.slug); });

  const meta = document.createElement('span');
  meta.className = 'revision-meta co-meta';
  if (p.difficulty) {
    const diff = document.createElement('span');
    diff.className = `${p.difficulty.toLowerCase()}-text`;
    diff.textContent = p.difficulty;
    meta.append(diff, ' · ');
  }
  meta.append(p.freq != null ? `frequency ${Math.round(p.freq)}` : `asked ${p.times}× (2022)`);
  if (p.recency <= 2 || p.recency === 4) {
    const badge = document.createElement('span');
    badge.className = 'co-badge' + (p.recency === 0 ? ' hot' : p.recency === 4 ? ' old' : '');
    badge.textContent = p.recency === 0 ? `🔥 ${RECENCY[0]}` : RECENCY[p.recency];
    meta.append(badge);
  }
  info.append(link, meta);

  const bar = document.createElement('div');
  bar.className = 'co-freq';
  const share = p.freq != null ? p.freq / maxFreq : p.times / maxTimes;
  bar.title = p.freq != null ? `Frequency ${Math.round(p.freq)} of 100` : `Reported ${p.times} times (2022)`;
  const fill = document.createElement('div');
  fill.style.width = `${Math.max(6, Math.round(share * 100))}%`;
  bar.appendChild(fill);

  li.append(rank, info, bar);
  return li;
}

// Open in the current tab; the tab watcher then loads it in the Hints tab
function open(slug) {
  try { chrome.tabs.update({ url: `https://leetcode.com/problems/${slug}/` }); } catch {}
  ctx.switchTab?.('hints');
}

// A different LeetCode problem → the filters go back to their defaults (the chosen company stays)
let lastSlug = '';
export function resetCompanyFilters(slug) {
  if (!slug || slug === lastSlug) return;
  const first = !lastSlug;
  lastSlug = slug;
  if (first) return;   // the panel just opened: keep what was saved
  prefs = { ...prefs, difficulty: '', period: '', hideSolved: false, hidePremium: false };
  shown = PAGE;
  savePrefs();
  if (el?.list && doc) render();
}

function savePrefs() {
  try { chrome.storage.local.set({ [PREFS_KEY]: prefs }).catch?.(() => {}); } catch {}
}
