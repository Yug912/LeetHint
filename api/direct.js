// api/direct.js — the user's OWN free API key: call the provider straight
// from the browser, with no LeetHint server in between.
//
// The key lives only in chrome.storage.local (ownKey: { provider, key }) and
// is sent only to that provider. Answers made with it stay in this browser —
// nothing here ever talks to the LeetHint Worker.
//
// Same prompts as the server (shared/prompts.js), same streamed reply format,
// so the rest of the extension can't tell the two apart.

import { buildPrompt } from '../shared/prompts.js';
import { readAnswerStream } from './ai.js';

// One fixed, tested model per provider — users don't pick models
export const OWN_KEY_PROVIDERS = {
  gemini: {
    name: 'Google Gemini', kind: 'gemini', model: 'gemini-flash-latest',
    fallbackModel: 'gemini-flash-lite-latest',   // when Flash answers 503 "high demand" (it does at busy hours)
    keyUrl: 'https://aistudio.google.com/apikey', host: 'https://generativelanguage.googleapis.com/*'
  },
  groq: {
    name: 'Groq', kind: 'openai', model: 'openai/gpt-oss-120b',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    keyUrl: 'https://console.groq.com/keys', host: 'https://api.groq.com/*'
  },
  openrouter: {
    name: 'OpenRouter', kind: 'openai', model: 'nvidia/nemotron-3-ultra-550b-a55b:free',   // a :free model (checked 2026-11-07)
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    keyUrl: 'https://openrouter.ai/keys', host: 'https://openrouter.ai/*',
    headers: { 'HTTP-Referer': 'https://github.com/Yug912/LeetHint', 'X-Title': 'LeetHint' }
  }
};

// ── the saved key ──
export async function getOwnKey() {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return null;
    const { ownKey } = await chrome.storage.local.get('ownKey');
    return ownKey?.key && OWN_KEY_PROVIDERS[ownKey.provider] ? ownKey : null;
  } catch {
    return null;
  }
}

// Access to the provider's site is an OPTIONAL host permission (manifest.json), so
// installing LeetHint doesn't ask for sites most users never use. Asked for when a key
// is saved (must run during the click); a saved key is only used while it's granted.
export async function allowProvider(provider) {
  const p = OWN_KEY_PROVIDERS[provider];
  if (!p || typeof chrome === 'undefined' || !chrome.permissions?.request) return !!p;
  try { return await chrome.permissions.request({ origins: [p.host] }); } catch { return false; }
}

export async function hasProviderAccess(provider) {
  const p = OWN_KEY_PROVIDERS[provider];
  if (!p || typeof chrome === 'undefined' || !chrome.permissions?.contains) return !!p;
  try { return await chrome.permissions.contains({ origins: [p.host] }); } catch { return false; }
}

// The saved key, only if LeetHint may reach its provider (else the server is used)
export async function getUsableOwnKey() {
  const k = await getOwnKey();
  return k && (await hasProviderAccess(k.provider)) ? k : null;
}

// A pasted key often comes with quotes, spaces, a line break or a zero-width character from
// the web page it was copied from — none of which a key ever contains. → the clean key, or ''
// when what's left can't be a key (a non-ASCII character would also break the request header).
export function cleanKey(raw) {
  let k = String(raw || '').replace(/[\s\u200B-\u200D\u2060\uFEFF"'`“”‘’]/g, '');
  // A known key inside a pasted line ("GEMINI_API_KEY=AIza…", "Authorization: Bearer gsk_…"): just the key
  const known = k.match(/AIza[0-9A-Za-z_-]{20,}|gsk_[0-9A-Za-z]{20,}|sk-or-[0-9A-Za-z-]{20,}/);
  if (known) return known[0].length <= 300 ? known[0] : '';   // real keys are under 100 letters
  k = k.replace(/^(authorization:?)?bearer:?/i, '').replace(/^[A-Za-z_]*(key|token)[:=]/i, '');
  return /^[\x21-\x7E]{10,300}$/.test(k) ? k : '';
}

// The provider a key belongs to, from its prefix (null when it doesn't say)
export function providerOfKey(key) {
  if (/^AIza/.test(key)) return 'gemini';
  if (/^gsk_/.test(key)) return 'groq';
  if (/^sk-or-/.test(key)) return 'openrouter';
  return null;
}

export async function setOwnKey(provider, key) {
  if (!key) return chrome.storage.local.remove('ownKey');
  return chrome.storage.local.set({ ownKey: { provider, key: key.trim() } });
}

// Token budgets per job — the same as the server's (backend/src/index.js)
export function maxTokensFor(action, problem, extra = {}) {
  const hard = /hard/i.test(problem?.difficulty || '');
  const base = {
    hints: hard ? 8000 : 4500, solve: hard ? 7000 : 3500, fix: hard ? 6000 : 4000,
    translate: 1500, translate_all: 500 + 650 * (extra.languages?.length || 0),
    interview_turn: 1200, interview_score: 2500, interview_summary: 800, speed: 2500
  }[action] || 4000;
  return base + (extra.language && !action.startsWith('translate') ? 400 : 0);
}

function effortFor(action, problem, lowEffort) {
  if (lowEffort || action.startsWith('translate') || action === 'interview_turn' || action === 'interview_summary' || action === 'speed') return 'low';
  if (action === 'interview_score') return 'medium';
  return /hard/i.test(problem?.difficulty || '') ? 'high' : 'medium';
}

// LeetHint's effort → Gemini's thinking level ('minimal' isn't accepted by the Flash model)
export const GEMINI_THINKING = { low: 'low', medium: 'medium', high: 'high' };

// The provider request for a prompt → { url, init }
export function buildDirectRequest(provider, key, prompt, { maxTokens = 4000, effort = 'medium', stream = true, model } = {}) {
  const p = OWN_KEY_PROVIDERS[provider];
  if (!p) throw new Error('Unknown provider.');
  if (p.kind === 'gemini') {
    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${model || p.model}:${stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }],
                               // Gemini thinks as long as it likes unless told: 10-40 s for a one-word answer
                               generationConfig: { temperature: 0.1, maxOutputTokens: Math.max(maxTokens, stream ? 12000 : 0),
                                                   thinkingConfig: { thinkingLevel: GEMINI_THINKING[effort] || 'medium' } } })
      }
    };
  }
  return {
    url: p.endpoint,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, ...p.headers },
      body: JSON.stringify({
        model: p.model, messages: [{ role: 'user', content: prompt }],
        temperature: 0.1, max_tokens: maxTokens, stream,
        ...(provider === 'openrouter' ? { reasoning: { effort } } : { reasoning_effort: effort, include_reasoning: false })
      })
    }
  };
}

// How long the provider says to wait, in seconds: Groq "try again in 6m31.8s" / "1h2m", Gemini "retry in 41.2s", or Retry-After
export function waitSeconds(msg, retryAfter) {
  const m = String(msg).match(/(?:try again|retry) in\s+((?:\d+(?:\.\d+)?\s*[hms]\s*){1,3})/i);
  if (m) return [...m[1].matchAll(/(\d+(?:\.\d+)?)\s*([hms])/gi)].reduce((t, [, n, u]) => t + n * { h: 3600, m: 60, s: 1 }[u.toLowerCase()], 0);
  const h = Number(retryAfter);
  return h > 0 ? h : null;
}
const inAbout = sec => sec < 90 ? 'about a minute' : sec < 5400 ? `about ${Math.ceil(sec / 60)} minutes` : `about ${Math.round(sec / 3600)} hours`;

// The provider's own error text, made readable
async function providerError(res, name) {
  const body = await res.json().catch(() => ({}));
  // the provider's text can carry account details (Groq: "organization org_…") — never shown
  const msg = String(body.error?.message || body[0]?.error?.message || `HTTP ${res.status}`)
    .replace(/\s*in organization `?org_\w+`?/gi, '').replace(/\borg_\w+/g, 'your account').slice(0, 300);
  // Groq "tokens per day (TPD)", OpenRouter "free-models-per-day", Gemini "exceeded your current quota … per day"
  const wait = res.status === 429 ? waitSeconds(body.error?.message || body[0]?.error?.message || '', res.headers?.get?.('retry-after')) : null;   // (before the 300-letter cut)
  const daily = /per[ -]day|\bTPD\b|\bRPD\b|daily|quota exceeded|exceeded your current quota/i.test(msg);
  // The provider retired or renamed the model LeetHint asks for (free models come and go):
  // not the user's fault, and LeetHint's server can still answer
  const modelGone = res.status === 404 || /no endpoints found|model[^.]{0,80}(not found|does not exist|not supported|decommissioned|deprecated|no longer available)/i.test(msg);
  const e = new Error(modelGone && res.status !== 401 && res.status !== 403
    ? `${name} no longer offers the AI model LeetHint uses with your key. LeetHint's server answers instead until the next LeetHint update.`
    : res.status === 429 && daily
    ? `Your ${name} key has used its free daily allowance. ${wait ? `More frees up in ${inAbout(wait)}` : 'It resets within 24 hours'}, or add a key from another provider in Settings.`
    : res.status === 429
    ? `${name} is limiting your key right now (too many requests a minute). Try again in a minute.`
    : res.status === 503 || res.status === 529 || /overloaded|high demand|UNAVAILABLE/i.test(msg)
    ? `${name} is overloaded right now (busy for everyone, not just your key). Try again in a minute.`
    : res.status === 401 || res.status === 403 || /api key|invalid/i.test(msg)
    ? `${name} rejected the key: ${msg}` : `${name}: ${msg}`);
  e.status = res.status;
  e.ownKey = true;
  e.limited = res.status === 429 || res.status === 503 || res.status === 529 || (modelGone && res.status !== 401 && res.status !== 403);   // → LeetHint's server answers instead (not interviews)
  e.daily = res.status === 429 && daily;   // used up for today → the panel opens the key settings
  return e;
}

// Same job as callBackend() in api/ai.js, straight to the provider
export async function callDirect(action, problem, opts = {}, ownKey) {
  const { code = '', onText, language, snippet, languages, snippets, interview, failure, codeLanguage, lowEffort = false } = opts;
  const p = OWN_KEY_PROVIDERS[ownKey.provider];
  const extra = { language, snippet, failure, languages, snippets, interview, codeLanguage };
  const prompt = buildPrompt(action, problem, code, extra);
  let res, model;
  try {
    ({ res, model } = await fetchProvider(ownKey.provider, ownKey.key, prompt,
      { maxTokens: maxTokensFor(action, problem, extra), effort: effortFor(action, problem, lowEffort) }, 180000));
  } catch (e) {
    // No answer in time: the provider is swamped — LeetHint's server answers instead (route())
    if (timedOut(e)) throw Object.assign(new Error(`${p.name} didn't answer in time (busy right now).`), { ownKey: true, limited: true });
    const err = new Error(`Could not reach ${p.name} — check your connection.`);
    err.offline = true;
    throw err;
  }
  if (!res.ok) throw await providerError(res, p.name);
  console.log(`LeetHint: ${action} reply (own key, ${p.name} ${model})`);
  // some models write their reasoning inside the answer: <think>…</think> is never part of it
  return (await readAnswerStream(res, p.kind, onText)).replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').trim();
}

// Overloaded right now (busy for everyone, not this key)
const overloaded = status => status === 503 || status === 529;

// The request, and once more on the provider's lighter model if the main one is overloaded or out of quota
const timedOut = e => e?.name === 'TimeoutError' || e?.name === 'AbortError';

// primaryMs: how long the main model may take before its fallback is tried. Only for replies
// that aren't streamed (the signal also covers reading the body, so a short limit would cut
// a long streamed answer). An overloaded model can hang instead of answering 503.
const primaryOutUntil = {};   // provider+key → time: its main model answered 429 (out of quota), go straight to the fallback
const SKIP_PRIMARY_MS = 15 * 60 * 1000;
export const forgetQuotaSkips = () => { for (const k in primaryOutUntil) delete primaryOutUntil[k]; };   // tests

async function fetchProvider(provider, key, prompt, options, timeoutMs, primaryMs = timeoutMs) {
  const p = OWN_KEY_PROVIDERS[provider];
  const go = (model, ms) => { const { url, init } = buildDirectRequest(provider, key, prompt, { ...options, model }); return fetch(url, { ...init, signal: AbortSignal.timeout(ms) }); };
  if (p.fallbackModel && primaryOutUntil[provider + key] > Date.now()) return { res: await go(p.fallbackModel, timeoutMs), model: p.fallbackModel };
  let res;
  try {
    res = await go(undefined, p.fallbackModel ? primaryMs : timeoutMs);
  } catch (e) {
    if (!timedOut(e) || !p.fallbackModel) throw e;
    console.warn(`LeetHint: ${p.model} didn't answer in time — trying ${p.fallbackModel}`);
    return { res: await go(p.fallbackModel, timeoutMs), model: p.fallbackModel };
  }
  // 429 too: Gemini's free limits are counted per model, so Flash-Lite still has its own allowance
  if (res.ok || !(overloaded(res.status) || res.status === 429) || !p.fallbackModel) return { res, model: p.model };
  console.warn(`LeetHint: ${p.model} answered ${res.status} — trying ${p.fallbackModel}`);
  if (res.status === 429) {   // as long as the provider says (a per-minute limit: under a minute), else 15 minutes
    const body = await res.text().catch(() => '');
    const wait = waitSeconds(body, res.headers?.get?.('retry-after'));
    primaryOutUntil[provider + key] = Date.now() + (wait ? Math.min(Math.max(wait, 10) * 1000, SKIP_PRIMARY_MS) : SKIP_PRIMARY_MS);
  }
  return { res: await go(p.fallbackModel, timeoutMs), model: p.fallbackModel };
}

// Settings → "Test key": one tiny request. → 'ok' or throws the provider's error
export async function testOwnKey(provider, key) {
  const p = OWN_KEY_PROVIDERS[provider];
  let res, slow = false;
  try {   // a thinking model can take a while even for "OK"; past 25 s its fallback model is tried
    ({ res } = await fetchProvider(provider, key, 'Reply with the single word OK.', { maxTokens: 300, effort: 'low', stream: false }, 35000, 25000));
  } catch (e) {
    if (!timedOut(e)) throw new Error(`Could not reach ${p.name} — check your connection.`);
    slow = true;
  }
  if (res?.ok) return 'ok';
  // Busy for everyone (or too slow to answer): the key may still be fine. Gemini can confirm it without generating anything.
  if ((slow || overloaded(res.status)) && p.kind === 'gemini') {
    const list = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
      { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (list?.ok) return 'busy';
  }
  if (slow) throw new Error(`${p.name} didn't answer in time (it's busy right now, not your connection). Try again in a minute.`);
  throw await providerError(res, p.name);
}
