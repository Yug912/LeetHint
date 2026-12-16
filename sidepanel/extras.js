// sidepanel/extras.js — the side panel's smaller features, kept out of
// sidepanel.js: pattern guess, confidence check, tilt detector, TLE warning,
// déjà vu, follow-ups, wrong-hint reports, streaks + CSV, own API key
// settings, the server's remote switches and its message banner.
//
// Logic lives in shared/patterns.js, shared/complexity.js and
// shared/insights.js (tested without Chrome); this file is only the DOM and
// chrome.storage around them. Every storage call is wrapped: a failure only
// means a feature shows less, never an error.

import { PATTERN_CHIPS, matchPattern, patternAccuracy, weakPatterns, canonicalPattern } from '../shared/patterns.js';
import { tleWarning, AUTO_MIN_OPS } from '../shared/complexity.js';
import { calibration, CONFIDENCE_MIN, confidenceOutcome, confidenceProgress, tiltCheck, easierProblem, dejaVu, streaks, activityDays, buildCsv } from '../shared/insights.js';
import { localDate } from '../shared/revision.js';
import { PROMPT_VERSION } from '../shared/prompts.js';
import { reportHint, getInstallId, sendFeedback, checkSpeedAI } from '../api/ai.js';
import { OWN_KEY_PROVIDERS, getOwnKey, getUsableOwnKey, hasProviderAccess, allowProvider, setOwnKey, testOwnKey, cleanKey, providerOfKey } from '../api/direct.js';
import { getRemoteConfig, CONFIG_DEFAULTS } from '../api/remote.js';
import { codeChangedMeaningfully, realInterview } from '../api/interview.js';
import { readEditor } from './editor.js';

const $ = id => document.getElementById(id);
let ctx = null;   // { getProblem, getHints, getProgress, unlockNext, isInterviewing, showToast, switchTab, openProblem, renderServiceStatus }
let config = { ...CONFIG_DEFAULTS };
let ownKeySet = false;

const store = {
  // a null in a damaged save is left out, so the reader's own default ({} / []) applies
  get: async keys => { try { return Object.fromEntries(Object.entries(await chrome.storage.local.get(keys)).filter(([, v]) => v !== null)); } catch { return {}; } },
  set: async obj => { try { await chrome.storage.local.set(obj); } catch {} }
};
const push = async (key, entry, max = 500) => {
  const { [key]: list = [] } = await store.get(key);
  list.push(entry);
  await store.set({ [key]: list.slice(-max) });
  return list;
};


// ─────────────────────────────────────────────
// SETUP
// ─────────────────────────────────────────────
export async function initExtras(context) {
  ctx = context;
  setupPatternGuess();
  setupConfidence();
  setupReport();
  setupFeedback();
  setupTle();
  setupSettings();
  $('dejavu-close')?.addEventListener('click', () => { $('dejavu-row').hidden = true; dejavuHiddenFor = ctx.getProblem()?.slug; });
  ownKeySet = !!(await getUsableOwnKey());
  await refreshRemoteConfig();
  setInterval(tiltTick, 60 * 1000);
}

// ── Remote switches (B4) ──
export const remote = () => config;
export const hasOwnKey = () => ownKeySet;

export async function refreshRemoteConfig() {
  config = await getRemoteConfig();
  const banner = $('remote-banner');
  if (banner) { banner.textContent = config.message; banner.hidden = !config.message; }
  renderTrialInfo();
  ctx?.onConfig?.(config);
  return config;
}

// "Free without a key: …" — the limits the server will apply (GET /config)
function renderTrialInfo() {
  const el = $('trial-info');
  if (!el) return;
  el.textContent = ownKeySet ? 'Using your own key — no daily limits from LeetHint.'
    : `Free without a key: ${config.trialSpeedChecksPerDay} AI speed checks and ${config.trialFixesPerDay} fixes a day${config.interview ? `, ${config.trialInterviewsPerDay} mock interviews (${config.trialInterviewMinutes} min) a day` : ''}. Hints are always free.`;
}


// ─────────────────────────────────────────────
// PROBLEM LIFECYCLE — called by sidepanel.js
// ─────────────────────────────────────────────
let current = '';          // slug the extras are showing
let dejavuHiddenFor = '';

export async function onProblemShown(problem) {
  current = problem?.slug || '';
  // A speed check still on its way is for the previous problem: drop its answer
  speedRun++;
  const speedBtn = $('btn-check-speed');
  if (speedBtn) speedBtn.disabled = false;
  hideAll();
  if (!current) return;
  await Promise.all([showPatternGuess(problem), showConfidence(problem), showDejaVu(problem), startTilt(problem)]);
}

export async function onHintsReady(hints) {
  const problem = ctx.getProblem();
  if (!problem?.slug || problem.slug !== current || !hints || hints.generating) return;
  await settlePendingGuess(problem, hints);
  showDejaVu(problem, hints);
  $('hint-tools').hidden = false;
  $('report-picker').hidden = true;
  $('report-detail').hidden = true;
  $('report-thanks').hidden = true;
  $('btn-report').hidden = reported.has(problem.slug);
  showFollowUps(hints);   // one collapsed line; answers stay hidden until clicked
}

// Accepted (or "I solved it"): score = this attempt's score
export async function onSolved(problem, { score }) {
  if (!problem?.slug) return;
  await push('activityLog', localDate(), 400);
  // Confidence: the latest open answer for this problem gets its outcome
  const { confidenceLog = [] } = await store.get('confidenceLog');
  let closed = null;
  for (let i = confidenceLog.length - 1; i >= 0; i--) {
    const e = confidenceLog[i];
    if (e.slug === problem.slug && e.solo === null) { e.solo = score === 100; closed = e; break; }
  }
  await store.set({ confidenceLog });
  $('confidence-row').hidden = true;
  // Tell them how their guess went (only on the problem still on screen)
  const outcome = closed && confidenceOutcome(closed.answer, closed.solo);
  if (outcome && problem.slug === current) showConfidenceResult(outcome.text, confidenceProgress(confidenceLog), outcome.right ? 'right' : 'off');
  const t = tiltFor(problem.slug);
  if (t) { t.solved = true; saveTilt(); }
  const hints = ctx.getHints();
  if (hints && !hints.generating) showFollowUps(hints);
}

// A revision done today counts for the streak too
export const onReviewed = () => push('activityLog', localDate(), 400);

function hideAll() {
  for (const id of ['pattern-guess', 'pattern-result', 'confidence-row', 'confidence-result', 'dejavu-row', 'tilt-card', 'hint-tools', 'followups-section', 'tle-warning']) {
    const el = $(id);
    if (el) el.hidden = true;
  }
  $('hint-content-1')?.classList.remove('awaiting-guess');
}


// ─────────────────────────────────────────────
// PATTERN GUESS (B10) — before Hint 1, skippable
// ─────────────────────────────────────────────
let pendingGuess = null;   // { slug, guess } waiting for the hints' pattern

function setupPatternGuess() {
  const chips = $('pattern-chips');
  if (!chips) return;
  chips.replaceChildren(...PATTERN_CHIPS.map(name => {
    const b = document.createElement('button');
    b.className = 'chip-btn';
    b.textContent = name;
    b.addEventListener('click', () => makeGuess(name));
    return b;
  }));
  $('pattern-skip').addEventListener('click', () => makeGuess(null));
}

async function showPatternGuess(problem) {
  const { patternGuesses = [] } = await store.get('patternGuesses');
  if (problem.slug !== current) return;
  const progress = ctx.getProgress();
  const already = patternGuesses.some(g => g.slug === problem.slug);
  // Only on a fresh attempt: nothing unlocked yet, no interview running
  if (already || progress.hintsUnlocked !== 1 || ctx.isInterviewing(problem.slug)) return;
  $('pattern-guess').hidden = false;
  $('hint-content-1').classList.add('awaiting-guess');
}

// Jumped to Hint 2+ without guessing: the guess question goes away (counted as skipped)
export function onHintUnlocked() {
  if ($('pattern-guess') && !$('pattern-guess').hidden) makeGuess(null);
}

async function makeGuess(guess) {
  const problem = ctx.getProblem();
  if (!problem?.slug) return;
  $('pattern-guess').hidden = true;
  $('hint-content-1').classList.remove('awaiting-guess');
  if (!guess) {
    await push('patternGuesses', { slug: problem.slug, guess: null, skipped: true, date: localDate() });
    return;
  }
  pendingGuess = { slug: problem.slug, guess };
  const hints = ctx.getHints();
  if (hints && !hints.generating && hints.pattern) await settlePendingGuess(problem, hints);
  else showGuessResult(`You guessed ${guess} — checking when the hints arrive…`);
}

async function settlePendingGuess(problem, hints) {
  if (!pendingGuess || pendingGuess.slug !== problem.slug) return;
  const { guess } = pendingGuess;
  pendingGuess = null;
  const correct = matchPattern(guess, { pattern: hints.pattern, topicTags: problem.topicTags || [] });
  await push('patternGuesses', { slug: problem.slug, guess, correct, pattern: hints.pattern || '', date: localDate() });
  const real = canonicalPattern(hints.pattern) || hints.pattern || 'Other';
  showGuessResult(correct ? `✓ ${guess} — right.` : `You guessed ${guess}; it's ${real}.`, correct);
}

function showGuessResult(text, right = false) {
  const el = $('pattern-result');
  el.textContent = text;
  el.classList.toggle('right', right);
  el.hidden = false;
}


// ─────────────────────────────────────────────
// CONFIDENCE (B11) — "Will you solve this without hints?"
// ─────────────────────────────────────────────
const skippedConfidence = new Set();

function setupConfidence() {
  $('confidence-row')?.querySelectorAll('[data-answer]').forEach(b => b.addEventListener('click', async () => {
    const problem = ctx.getProblem();
    $('confidence-row').hidden = true;
    if (!problem?.slug) return;
    if (b.dataset.answer === 'skip') { skippedConfidence.add(problem.slug); return; }
    await push('confidenceLog', { slug: problem.slug, answer: b.dataset.answer,
                                  difficulty: String(problem.difficulty || '').toLowerCase(), date: localDate(), solo: null });
    if (problem.slug !== current) return;
    const label = b.dataset.answer[0].toUpperCase() + b.dataset.answer.slice(1);
    showConfidenceResult(`Noted: ${label}. When you solve it, we'll show whether you were right.`, '', '');
  }));
  $('confidence-result-close')?.addEventListener('click', () => { $('confidence-result').hidden = true; });
}

function showConfidenceResult(text, sub, tone) {
  const el = $('confidence-result');
  if (!el) return;
  el.classList.remove('right', 'off');
  if (tone) el.classList.add(tone);
  $('confidence-result-text').textContent = text;
  $('confidence-result-sub').textContent = sub;
  el.hidden = false;
}

async function showConfidence(problem) {
  if (skippedConfidence.has(problem.slug) || ctx.isInterviewing(problem.slug)) return;
  const [{ confidenceLog = [] }, { stats = {} }] = await Promise.all([store.get('confidenceLog'), store.get('stats')]);
  if (problem.slug !== current) return;
  const progress = ctx.getProgress();
  const solvedBefore = stats.problems?.[problem.slug]?.solved;
  const answered = confidenceLog.some(e => e.slug === problem.slug && (e.date === localDate() || !progress.review));
  // A fresh attempt only: new problem (or a due review), nothing unlocked yet
  if (answered || progress.hintsUnlocked !== 1 || (solvedBefore && !progress.review)) return;
  $('confidence-row').hidden = false;
}


// ─────────────────────────────────────────────
// DÉJÀ VU (B14)
// ─────────────────────────────────────────────
async function showDejaVu(problem, hints) {
  if (dejavuHiddenFor === problem.slug) return;
  const { stats = {} } = await store.get('stats');
  if (problem.slug !== current) return;
  const match = dejaVu({ slug: problem.slug, pattern: hints?.pattern || '', topicTags: problem.topicTags || [] }, stats.problems || {});
  const row = $('dejavu-row');
  if (!match) { row.hidden = true; return; }
  const link = $('dejavu-link');
  link.textContent = match.message;
  link.href = `https://leetcode.com/problems/${match.slug}/`;
  link.onclick = e => { e.preventDefault(); ctx.openProblem(match.slug); };
  row.hidden = false;
}


// ─────────────────────────────────────────────
// TILT (B12) — gentle help when it's going badly, once per problem
// ─────────────────────────────────────────────
let tilt = {};   // { [slug]: { openedAt, failures, lastChangeAt, lastCode, difficulty, solved, shown, day } }

const tiltFor = slug => tilt[slug];
const saveTilt = () => store.set({ tiltState: tilt });

async function startTilt(problem) {
  const { tiltState = {}, stats = {} } = await store.get(['tiltState', 'stats']);
  const today = localDate();
  // Keep only today's problems
  tilt = Object.fromEntries(Object.entries(tiltState).filter(([, t]) => t.day === today));
  if (!tilt[problem.slug]) {
    const now = Date.now();
    tilt[problem.slug] = { openedAt: now, failures: [], lastChangeAt: now, lastCode: null,
                           difficulty: String(problem.difficulty || '').toLowerCase(),
                           solved: stats.problems?.[problem.slug]?.solved === true && !ctx.getProgress().review,
                           shown: false, day: today };
  }
  await saveTilt();
}

export async function onFailed(slug, verdict) {
  const t = tiltFor(slug);
  if (!t) return;
  t.failures.push(Date.now());
  t.lastVerdict = verdict;
  await saveTilt();
  showTiltIfNeeded(slug);
}

// Every minute: has the code changed? Is it time for the card?
async function tiltTick() {
  const slug = current;
  const t = tiltFor(slug);
  if (!t || t.shown || t.solved || document.visibilityState !== 'visible') return;
  const ed = await readEditor(slug);
  if (ed && slug === current) {
    if (t.lastCode === null) t.lastCode = ed.code;              // the baseline
    else if (codeChangedMeaningfully(t.lastCode, ed.code)) { t.lastCode = ed.code; t.lastChangeAt = Date.now(); }
    await saveTilt();
  }
  showTiltIfNeeded(slug);
}

async function showTiltIfNeeded(slug) {
  const t = tiltFor(slug);
  if (slug !== current || ctx.isInterviewing(slug)) return;
  const hit = tiltCheck(t);
  if (!hit) return;
  t.shown = true;
  await saveTilt();
  const problem = ctx.getProblem();
  const { stats = {} } = await store.get('stats');
  const easier = easierProblem({ slug, pattern: ctx.getHints()?.pattern, difficulty: problem?.difficulty }, stats.problems || {});
  $('tilt-title').textContent = hit.reason === 'failures'
    ? 'Three wrong submissions in 10 minutes — a short break usually beats another quick try.'
    : `You've been on this for ${hit.minutes} minutes without much change. That's normal on hard ones.`;
  const actions = $('tilt-actions');
  actions.replaceChildren();
  const button = (label, fn) => {
    const b = document.createElement('button');
    b.className = 'chip-btn';
    b.textContent = label;
    b.addEventListener('click', () => { $('tilt-card').hidden = true; push('tiltLog', { slug, reason: hit.reason, action: label, date: localDate() }, 300); fn?.(); });
    actions.appendChild(b);
  };
  button('Take 5 minutes', () => ctx.showToast('⏸ Fresh eyes help — come back in 5'));
  if (ctx.getProgress().hintsUnlocked !== 'solution') button('Unlock the next hint', () => ctx.unlockNext());
  if (easier) button(`Try ${easier.title}`, () => ctx.openProblem(easier.slug));
  $('tilt-card').hidden = false;
  push('tiltLog', { slug, reason: hit.reason, action: 'shown', date: localDate() }, 300);
}


// ─────────────────────────────────────────────
// TLE WARNING (B13) — on Run/Submit and from "Check speed"
// ─────────────────────────────────────────────
let dismissedCode = '';

function setupTle() {
  $('btn-check-speed')?.addEventListener('click', () => checkSpeed({ manual: true }));
  $('tle-close')?.addEventListener('click', () => { $('tle-warning').hidden = true; dismissedCode = lastChecked; });
}

let lastChecked = '';
let aiShownFor = '';   // the code the AI's answer on screen is about (the automatic check leaves it alone)
let speedRun = 0;      // a newer click wins over an older answer still on its way

// Fills the box: lines of text, an optional note and an optional button
function showSpeed({ tone, lines, note = '', action = null }) {
  const box = $('tle-warning'), text = $('tle-text'), n = $('tle-note');
  text.replaceChildren(...lines.flatMap((l, i) => {
    const span = document.createElement('span');
    span.className = i === 0 ? 'tle-head' : 'tle-line';
    span.textContent = l;
    return [span];
  }));
  n.replaceChildren(document.createTextNode(note));
  if (action) {
    const btn = document.createElement('button');
    btn.className = 'link-btn tle-action';
    btn.textContent = action.label;
    btn.addEventListener('click', action.onClick);
    n.append(' ', btn);
  }
  box.classList.toggle('ok', tone === 'ok');
  box.classList.toggle('warn', tone === 'warn');
  box.hidden = false;
}

const QUICK_NOTE = 'Quick estimate from your loops — not exact.';

// This problem's verified solutions (the tested static file only, never live AI code): the quick
// estimate stays quiet when it reads the user's code as no slower than these known-good ones
function verifiedRefs(problem) {
  const h = ctx.getHints?.();
  if (!h || h.source !== 'static' || h.generating) return [];
  const p = ctx.getProblem?.();
  if (!p?.slug || p.slug !== problem?.slug) return [];
  const all = { cpp: h.solution?.code, ...(h.translations || {}) };
  return Object.entries(all).filter(([, code]) => typeof code === 'string' && code.trim()).map(([lang, code]) => ({ lang, code }));
}

// manual: the "Check speed" button → the in-browser estimate at once, then the AI's
// answer for this exact code (free checks a day, unlimited with the user's own key).
// Automatic (on Run/Submit): the in-browser estimate only, shown only when it warns.
export async function checkSpeed({ manual = false } = {}) {
  const problem = ctx.getProblem();
  if (!problem?.slug) return;
  const ed = await readEditor(problem.slug);
  const box = $('tle-warning');
  if (!ed?.code?.trim()) {
    if (manual) ctx.showToast('Open the problem\'s LeetCode tab to check your code');
    return;
  }
  lastChecked = ed.code;
  if (!manual && (ed.code === dismissedCode || ed.code === aiShownFor)) return;
  // Automatic: only when the estimate is far over the limit (rarely wrong); otherwise silent
  if (!manual) {
    const far = tleWarning(problem.description, ed.code, ed.lang, { minOps: AUTO_MIN_OPS, refs: verifiedRefs(problem) });
    if (!far) { box.hidden = true; return; }
    aiShownFor = '';
    showSpeed({ tone: 'bad', lines: [`⏱ ${far.message}`], note: `${QUICK_NOTE} Click "Check speed" for an exact AI check.` });
    return;
  }
  // Still LeetCode's empty starter code: nothing to check (and no free AI check spent on it)
  const squash = c => String(c || '').replace(/\s+/g, '');
  const starter = problem.codeSnippets?.[ed.lang];
  if (starter && squash(starter) === squash(ed.code)) {
    showSpeed({ tone: 'warn', lines: ['✍️ Write your solution in the editor first — Check speed reads your code.'], note: '' });
    return;
  }
  const w = tleWarning(problem.description, ed.code, ed.lang, { refs: verifiedRefs(problem) });
  const quick = w ? `⏱ ${w.message}` : '✓ No obvious time-limit risk for these constraints.';

  const run = ++speedRun;
  const btn = $('btn-check-speed');
  // no early verdict (the estimate is wrong too often): the AI answers in a few seconds
  showSpeed({ tone: 'warn', lines: ['⏳ Checking your exact code against the constraints…'], note: 'AI check — it does not run your code.' });
  if (btn) btn.disabled = true;
  try {
    const r = await checkSpeedAI(problem, ed.code, ed.lang);
    if (run !== speedRun) return;
    const head = r.fits === 'yes' ? `✓ Fits the time limit — ${r.time}`
               : r.fits === 'borderline' ? `⚠ Borderline — ${r.time} may time out (especially in Python/Java)`
               : `⏱ Likely Time Limit Exceeded — ${r.time}`;
    const lines = [head];
    if (r.ops) lines.push(`About ${r.ops.replace(/^about\s+/i, '').replace(/\s*(at|for) the (largest|maximum|max) input\.?\s*$/i, '').replace(/\.\s*$/, '')} at the largest input.`);
    if (r.why) lines.push(r.why);
    if (r.fits !== 'yes' && r.target && !/already fine/i.test(r.target)) lines.push(`Aim for: ${r.target}`);
    aiShownFor = ed.code;
    showSpeed({ tone: r.fits === 'yes' ? 'ok' : r.fits === 'borderline' ? 'warn' : 'bad', lines,
                note: `Checked by AI against the constraints${ownKeySet ? ' (your own key)' : ''}${r.remembered ? ' · same code as before' : ''} — it does not run your code.` });
  } catch (e) {
    if (run !== speedRun) return;
    aiShownFor = '';
    if (e.code === 'trial_used') {
      // limit reached: say only that — the rough loop estimate is too often wrong to show alone
      showSpeed({ tone: 'warn', lines: ['🔒 Free AI speed checks limit reached for today.'], note: e.message,
                  action: { label: 'Add a free key', onClick: () => openOwnKeySettings(e.message) } });
      openOwnKeySettings(e.message);
    } else if (e.suggestKey) {
      // the server didn't answer in time (too busy): your own key answers straight away
      showSpeed({ tone: 'warn', lines: ['⏳ LeetHint\'s server is busy right now.', quick], note: e.message,
                  action: { label: 'Add a free key', onClick: () => openOwnKeySettings(e.message) } });
    } else {
      showSpeed({ tone: w ? 'bad' : 'ok', lines: [quick], note: `${QUICK_NOTE} (AI check unavailable: ${e.message})` });
      if (e.ownKey && e.daily) openOwnKeySettings(e.message);   // your key's day is used up: another provider's key helps
    }
  } finally {
    if (run === speedRun && btn) btn.disabled = false;
  }
}


// ─────────────────────────────────────────────
// FOLLOW-UPS (B6) — a collapsed "Interview follow-ups" line under the hints;
// it expands on click, and each answer stays hidden until its question is clicked
// ─────────────────────────────────────────────
function showFollowUps(hints) {
  const list = $('followups-list');
  const items = (hints.followUps || []).filter(f => f?.q && f?.a);
  if (!items.length) { $('followups-section').hidden = true; return; }
  list.replaceChildren(...items.map(({ q, a }) => {
    const d = document.createElement('details');
    d.className = 'followup';
    const s = document.createElement('summary');
    s.textContent = q;
    const p = document.createElement('p');
    p.textContent = a;
    d.append(s, p);
    return d;
  }));
  $('followups-count').textContent = items.length;
  $('followups-panel').open = false;   // collapsed for every new problem
  $('followups-section').hidden = false;
}


// ─────────────────────────────────────────────
// REPORT A WRONG HINT (B6)
// ─────────────────────────────────────────────
const reported = new Set();

function setupReport() {
  let reason = '';
  const close = () => { $('report-picker').hidden = true; $('report-detail').hidden = true; reason = ''; };
  $('btn-report')?.addEventListener('click', () => {
    if (reported.has(current)) return;
    const open = $('report-picker').hidden && $('report-detail').hidden;
    close();
    $('report-picker').hidden = !open;
  });
  // A reason first, then what's wrong: a wrong solution needs the failing test
  $('report-picker')?.querySelectorAll('[data-reason]').forEach(b => b.addEventListener('click', () => {
    reason = b.dataset.reason;
    $('report-picker').querySelectorAll('[data-reason]').forEach(x => x.classList.toggle('picked', x === b));
    $('report-detail').hidden = false;
    const note = $('report-note');
    note.placeholder = reason === 'wrong_solution'
      ? "Paste LeetCode's failing test: Input, Output and Expected (or the compile error). Needed to check it."
      : "What's wrong with the hint? (one or two lines)";
    note.classList.remove('needs-input');
    note.focus();
  }));
  $('report-cancel')?.addEventListener('click', close);
  $('report-note')?.addEventListener('input', () => $('report-note').classList.remove('needs-input'));
  $('report-send')?.addEventListener('click', async () => {
    const problem = ctx.getProblem();
    const note = $('report-note').value.trim();
    if (!problem?.slug || !reason) return;
    // Accuracy first, and a click "for fun" can't send an empty report
    if (reason === 'wrong_solution' ? !looksLikeFailingTest(note) : note.length < 5) {
      $('report-note').classList.add('needs-input');
      ctx.showToast?.(reason === 'wrong_solution' ? 'Paste the failing test from LeetCode first (Input and Expected).' : 'Say in a few words what is wrong.');
      $('report-note').focus();
      return;
    }
    await sendReport(problem, reason, note);
    close();
    $('report-note').value = '';
  });
}

// A pasted LeetCode result: an Input with an Expected/Output, or a compile/runtime error
export function looksLikeFailingTest(text) {
  const t = String(text || '');
  return (/input/i.test(t) && /(expected|output)/i.test(t) && t.length >= 12) ||
         /(compile error|runtime error|error:|time limit exceeded|memory limit exceeded)/i.test(t);
}

// ─────────────────────────────────────────────
// FEEDBACK (end of the Stats tab)
// ─────────────────────────────────────────────
function setupFeedback() {
  const send = $('feedback-send');
  if (!send) return;
  let kind = 'idea';
  const kinds = [...document.querySelectorAll('#feedback-kind button')];
  const placeholder = { idea: 'What would make LeetHint better for you?', bug: 'What went wrong? Which problem, and what did you expect?', other: 'Anything you want to tell us…' };
  kinds.forEach(b => b.addEventListener('click', () => {
    kind = b.dataset.kind;
    kinds.forEach(x => x.classList.toggle('active', x === b));
    $('feedback-message').placeholder = placeholder[kind];
  }));
  $('feedback-message').addEventListener('input', () => $('feedback-message').classList.remove('needs-input'));
  send.addEventListener('click', async () => {
    const message = $('feedback-message').value.trim();
    const status = $('feedback-status');
    if (message.length < 3) {
      $('feedback-message').classList.add('needs-input');
      $('feedback-message').focus();
      status.textContent = 'Write a few words first.';
      return;
    }
    send.disabled = true;
    status.textContent = 'Sending…';
    let version = '';
    try { version = chrome.runtime.getManifest().version; } catch {}
    const r = await sendFeedback({ kind, message, contact: $('feedback-contact').value.trim(), version });
    send.disabled = false;
    if (r.ok) {
      $('feedback-message').value = '';
      status.textContent = 'Thank you! Your feedback was sent.';
    } else status.textContent = r.message;
  });
}

// Sent once per problem per panel session; the server keeps one per install per day
export async function sendReport(problem, reason, note) {
  if (!problem?.slug || reported.has(problem.slug)) return false;
  reported.add(problem.slug);
  $('btn-report').hidden = true;
  const ok = await reportHint({ slug: problem.slug, promptVersion: ctx.getHints()?.promptVersion || PROMPT_VERSION, reason, note });
  if (ok && problem.slug === current) $('report-thanks').hidden = false;
  return ok;
}


// ─────────────────────────────────────────────
// STATS + REVISION TABS (B10, B11, B15)
// ─────────────────────────────────────────────
export async function renderStatsExtras() {
  const data = await store.get(['stats', 'revisionQueue', 'activityLog', 'patternGuesses', 'confidenceLog']);
  const s = streaks(activityDays(data));
  $('stat-streak').textContent = s.current;
  $('stat-best-streak').textContent = s.best;

  // Pattern recognition bars (patterns with 3+ guesses)
  const guesses = (data.patternGuesses || []).filter(g => g.guess && typeof g.correct === 'boolean');
  const acc = patternAccuracy(guesses);
  $('pattern-stats').hidden = !acc.length;
  $('pattern-bars').replaceChildren(...acc.map(e => {
    const row = document.createElement('div');
    row.className = 'pattern-bar-row';
    const name = document.createElement('span');
    name.textContent = e.pattern;
    const wrap = document.createElement('div');
    wrap.className = 'pattern-bar-wrap';
    const bar = document.createElement('div');
    bar.className = `pattern-bar${e.pct < 50 ? ' weak' : ''}`;
    bar.style.width = `${e.pct}%`;
    wrap.appendChild(bar);
    const count = document.createElement('span');
    count.className = 'pattern-bar-count';
    count.textContent = `${e.correct}/${e.total}`;
    row.append(name, wrap, count);
    return row;
  }));

  // Confidence calibration (after 10 answered)
  const cal = calibration(data.confidenceLog || []);
  const confAnswered = (data.confidenceLog || []).some(e => typeof e.solo === 'boolean');
  $('confidence-card').hidden = !cal && !confAnswered;
  if (cal) {
    const verdict = { overconfident: 'You tend to be overconfident', underconfident: 'You tend to be underconfident', 'well-calibrated': 'You are well-calibrated' }[cal.verdict];
    $('confidence-summary').textContent = (cal.yesSoloPct === null ? '' : `When you say Yes, you solve it alone ${cal.yesSoloPct}% of the time. `) + `${verdict}.`;
    $('confidence-by-difficulty').replaceChildren(...Object.entries(cal.byDifficulty).map(([d, j]) => {
      const p = document.createElement('p');
      p.className = 'confidence-diff';
      p.textContent = `${d[0].toUpperCase() + d.slice(1)}: ${j.verdict} — expected ${Math.round(j.predicted * 100)}%, solved alone ${Math.round(j.actual * 100)}% (${j.count})`;
      return p;
    }));
  } else {
    const answered = (data.confidenceLog || []).filter(e => typeof e.solo === 'boolean').length;
    $('confidence-summary').textContent = `${answered}/${CONFIDENCE_MIN} solved after answering "Will you solve this without hints?". Your report shows at ${CONFIDENCE_MIN}.`;
    $('confidence-by-difficulty').replaceChildren();
  }

  const id = await getInstallId();
  $('install-id').textContent = id || 'not created yet';
}

// Revision tab: patterns recognised under 50% → solved problems to practise
export async function renderRevisionExtras() {
  const { patternGuesses = [], stats = {} } = await store.get(['patternGuesses', 'stats']);
  const weak = weakPatterns(patternGuesses.filter(g => g.guess && typeof g.correct === 'boolean'));
  $('weak-patterns').hidden = !weak.length;
  if (!weak.length) return;
  const practise = slugPattern => Object.entries(stats.problems || {})
    .filter(([, p]) => canonicalPattern(p.pattern) === slugPattern && p.title).slice(0, 2).map(([, p]) => p.title);
  $('weak-patterns-text').textContent = weak.map(w => {
    const ex = practise(w.pattern);
    return `${w.pattern}: spotted ${w.correct} of ${w.total}${ex.length ? ` — re-solve ${ex.join(', ')}` : ''}`;
  }).join(' · ');
}


// ─────────────────────────────────────────────
// SETTINGS — own key (B7), CSV (B15), server status only when seen (B3)
// ─────────────────────────────────────────────
function setupSettings() {
  const provider = $('own-key-provider'), input = $('own-key-input'), status = $('own-key-status');
  if (!provider) return;
  const note = () => { $('own-key-note').textContent = `Your key is stored on this computer and sent only to ${OWN_KEY_PROVIDERS[provider.value].name}.`; };
  provider.addEventListener('change', note);

  getOwnKey().then(async k => {
    if (k) {
      provider.value = k.provider; input.value = k.key; $('btn-remove-key').hidden = false;
      if (await hasProviderAccess(k.provider)) { status.textContent = '✓ Key saved'; status.className = 'settings-hint own-key-status ok'; }
      else { status.textContent = `Key saved, but LeetHint isn't allowed to reach ${OWN_KEY_PROVIDERS[k.provider].name} yet. Click Test & save and choose Allow – until then LeetHint's server is used.`; status.className = 'settings-hint own-key-status bad'; }
    }
    note();
  });

  $('btn-key-back')?.addEventListener('click', () => { $('own-key-reason').hidden = true; ctx.switchTab(keyBackTab); });

  $('btn-test-key').addEventListener('click', async () => {
    if (!input.value.trim()) { status.textContent = 'Paste a key first.'; status.className = 'settings-hint own-key-status bad'; return; }
    const key = cleanKey(input.value);
    if (!key) { status.textContent = 'That doesn\'t look like an API key. Copy it again from the provider\'s page (only the key itself).'; status.className = 'settings-hint own-key-status bad'; return; }
    input.value = key;
    // A Gemini key with Groq selected (etc.): use the provider the key is for
    const belongs = providerOfKey(key);
    let switched = '';
    if (belongs && belongs !== provider.value && OWN_KEY_PROVIDERS[belongs]) {
      provider.value = belongs;
      note();
      switched = `This is a ${OWN_KEY_PROVIDERS[belongs].name} key, so the provider was switched to it. `;
    }
    // Access to the provider's site is optional: asked for here, on the click (Chrome only
    // shows the prompt during a user gesture, so this must be the first await)
    if (!(await allowProvider(provider.value))) {
      status.textContent = `LeetHint needs your OK to talk to ${OWN_KEY_PROVIDERS[provider.value].name} with your key. Click Test & save again and choose Allow.`;
      status.className = 'settings-hint own-key-status bad';
      return;
    }
    status.textContent = switched + 'Testing…';
    status.className = 'settings-hint own-key-status';
    try {
      const result = await testOwnKey(provider.value, key);
      await setOwnKey(provider.value, key);
      ownKeySet = true;
      status.textContent = switched + (result === 'busy'
        ? `✓ Key saved. ${OWN_KEY_PROVIDERS[provider.value].name} is busy for everyone right now; until it answers, Check speed and Fix use LeetHint's server.`
        : '✓ Key works — saved on this computer');
      if (!$('own-key-reason').hidden) $('own-key-reason-text').textContent = '✅ Key saved. Go back and try again: LeetHint\'s daily limits no longer apply.';
      status.className = 'settings-hint own-key-status ok';
      $('btn-remove-key').hidden = false;
      renderTrialInfo();
      ctx.onConfig?.(config);
    } catch (e) {
      status.textContent = e.message;
      status.className = 'settings-hint own-key-status bad';
    }
  });

  $('btn-remove-key').addEventListener('click', async () => {
    const was = await getOwnKey();
    await setOwnKey(provider.value, '');
    if (was) chrome.permissions?.remove({ origins: [OWN_KEY_PROVIDERS[was.provider].host] }).catch(() => {});
    ownKeySet = false;
    input.value = '';
    $('btn-remove-key').hidden = true;
    status.textContent = 'Key removed.';
    status.className = 'settings-hint own-key-status';
    renderTrialInfo();
    ctx.onConfig?.(config);
  });

  $('btn-export-csv').addEventListener('click', async () => {
    const data = await store.get(['stats', 'revisionQueue', 'interviewHistory']);
    data.interviewHistory = (Array.isArray(data.interviewHistory) ? data.interviewHistory : []).filter(realInterview);   // not the ungraded ones
    const url = URL.createObjectURL(new Blob([buildCsv(data)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `leethint-${localDate()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });

  // /health only once Settings is actually on screen, once per panel open
  const section = $('own-key-settings')?.closest('.settings-section');
  if (section && 'IntersectionObserver' in window) {
    const seen = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      seen.disconnect();
      ctx.renderServiceStatus();
    });
    seen.observe(section);
  }
}

// "Add a free key" buttons (trial used up) → the own-key settings
// reason: the limit message, shown above the form (the user was moved here from another tab)
let keyBackTab = 'hints';
export function openOwnKeySettings(reason = '', backTab = 'hints') {
  const box = $('own-key-reason');
  if (box) {
    box.hidden = !reason;
    $('own-key-reason-text').textContent = reason ? `🔑 ${reason}` : '';
    keyBackTab = backTab;
  }
  ctx.switchTab('stats');
  const fold = $('own-key-fold');
  if (fold) fold.open = true;   // the key form sits in a collapsed section
  setTimeout(() => {
    $(reason ? 'own-key-reason' : 'own-key-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('own-key-input')?.focus();
  }, 50);
}
