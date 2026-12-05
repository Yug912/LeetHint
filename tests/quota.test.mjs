// One global quota (A11) — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuotaBook, QuotaKeeper, quotaClient, SHARES } from '../backend/src/quota.js';

const T0 = Date.UTC(2026, 10, 20, 12);

test('the day is split 70 / 25 / 5', () => {
  assert.deepEqual(SHARES, { hints: 0.70, trial: 0.25, reserve: 0.05 });
  const b = new QuotaBook({}, 1000);
  assert.equal(b.reserve({ key: 'G/m', provider: 'G', tokens: 250, share: 'trial' }, T0).ok, true);
  assert.deepEqual(b.reserve({ key: 'G/m', provider: 'G', tokens: 1, share: 'trial' }, T0), { ok: false, reason: 'daily_share' });
  assert.equal(b.reserve({ key: 'G/m', provider: 'G', tokens: 700, share: 'hints' }, T0).ok, true);
  // hints may borrow the 5% reserve, trials may not
  assert.equal(b.reserve({ key: 'G/m', provider: 'G', tokens: 50, share: 'hints' }, T0).ok, true);
  assert.deepEqual(b.snapshot({}, T0).used, { hints: 700, trial: 250, reserve: 50, paid: 0 });
  assert.equal(b.reserve({ key: 'G/m', provider: 'G', tokens: 1, share: 'hints' }, T0).ok, false);
  assert.equal(b.snapshot({}, T0).byProvider.G, 1000);
});

test('the budget resets at midnight UTC', () => {
  const b = new QuotaBook({}, 1000);
  b.reserve({ key: 'k', tokens: 250, share: 'trial' }, T0);
  assert.equal(b.reserve({ key: 'k', tokens: 250, share: 'trial' }, T0 + 12 * 3600e3).ok, true);
});

test('paused models and providers are refused until their pause ends', () => {
  const b = new QuotaBook({}, 1e6);
  b.pause({ key: 'Groq/a', until: T0 + 1000 });
  b.pause({ key: 'Workers AI', until: T0 + 1000 });
  assert.deepEqual(b.reserve({ key: 'Groq/a', provider: 'Groq', tokens: 1 }, T0), { ok: false, reason: 'paused' });
  assert.equal(b.reserve({ key: 'Groq/b', provider: 'Groq', tokens: 1 }, T0).ok, true);
  assert.equal(b.reserve({ key: 'Workers AI/x', provider: 'Workers AI', tokens: 1 }, T0).ok, false);
  assert.equal(b.reserve({ key: 'Groq/a', provider: 'Groq', tokens: 1 }, T0 + 2000).ok, true);
  assert.deepEqual(Object.keys(b.snapshot({}, T0).paused).sort(), ['Groq/a', 'Workers AI']);
});

test('trial interviews: at most 3 at once, and only with ~60k trial tokens left', () => {
  const b = new QuotaBook({}, 1e6);
  for (const id of ['a', 'b', 'c']) assert.equal(b.admitInterview({ id }, T0).ok, true);
  assert.deepEqual(b.admitInterview({ id: 'd' }, T0), { ok: false, reason: 'busy' });
  assert.equal(b.admitInterview({ id: 'a' }, T0).ok, true);           // a running one is fine
  b.endInterview({ id: 'a' });
  assert.equal(b.admitInterview({ id: 'd' }, T0).ok, true);
  assert.deepEqual(b.admitInterview({ id: 'e' }, T0 + 9 * 60e3), { ok: false, reason: 'busy' });   // 9 quiet min: still running
  assert.equal(b.admitInterview({ id: 'e' }, T0 + 11 * 60e3).ok, true); // 10 min with no turn (not even a nudge): closed
  const poor = new QuotaBook({}, 200_000);                              // trial share = 50k < 60k
  assert.deepEqual(poor.admitInterview({ id: 'x' }, T0), { ok: false, reason: 'daily_share' });
});

test('the Durable Object keeps its book in storage across restarts', async () => {
  const store = new Map();
  const ctx = { storage: { get: async k => store.get(k), put: async (k, v) => { store.set(k, structuredClone(v)); } } };
  const env = { QUOTA_DAILY_TOKENS: '1000' };
  const ask = (dobj, op, args) => dobj.fetch(new Request(`https://quota/${op}`, { method: 'POST', body: JSON.stringify(args) })).then(r => r.json());
  let dobj = new QuotaKeeper(ctx, env);
  assert.equal((await ask(dobj, 'reserve', { key: 'k', tokens: 200, share: 'trial' })).ok, true);
  dobj = new QuotaKeeper(ctx, env);                                     // evicted and restarted
  assert.deepEqual(await ask(dobj, 'reserve', { key: 'k', tokens: 100, share: 'trial' }), { ok: false, reason: 'daily_share' });
});

test('client: Durable Object when bound, never throws when it fails', async () => {
  const env = { QUOTA: { idFromName: n => n, get: () => ({ fetch: async () => { throw new Error('down'); } }) } };
  const q = quotaClient(env);
  assert.deepEqual(await q.reserve({ key: 'k', tokens: 1 }), { ok: true });
  assert.deepEqual(await q.snapshot(), { buckets: {}, paused: {} });
});

test('server: trial share used up → trial_used, while hints keep working', async () => {
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/models')) return Response.json({ data: [{ id: 'openai/gpt-oss-120b' }] });
    return new Response('data: {"choices":[{"delta":{"content":"x"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  };
  const { default: worker } = await import('../backend/src/index.js?quota');
  const env = { GROQ_API_KEY: 't', PROVIDER_ORDER: 'groq', QUOTA_DAILY_TOKENS: '20000' };   // trial share: 5,000
  const call = action => worker.fetch(new Request('https://api.test/v1/generate', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'chrome-extension://test' },
    body: JSON.stringify({ action, problem: { slug: 'two-sum', title: 'Two Sum', difficulty: 'Easy', description: 'x' }, code: 'class Solution {};' })
  }), env, { waitUntil() {} });
  assert.equal((await call('fix')).status, 200);        // ~4,000 tokens
  const r = await call('fix');
  assert.equal(r.status, 403);
  assert.equal((await r.json()).error, 'trial_used');
  assert.equal((await call('hints')).status, 200);
});

test('the Adaption credit has its own daily guard and lets more interviews run at once', () => {
  const b = new QuotaBook({}, 1000, 200000);
  assert.equal(b.reserve({ key: 'A/m', provider: 'Adaption', tokens: 150000, share: 'paid' }, T0).ok, true);
  assert.deepEqual(b.reserve({ key: 'A/m', provider: 'Adaption', tokens: 60000, share: 'paid' }, T0), { ok: false, reason: 'paid_daily' });
  assert.equal(b.snapshot({}, T0).used.trial, 0);   // never touches the free shares
  const c = new QuotaBook({}, 1000, 10000000);
  for (let i = 0; i < 5; i++) assert.equal(c.admitInterview({ id: `i${i}`, paid: true }, T0).ok, true);   // > 3 at once
  assert.deepEqual(c.admitInterview({ id: 'i5' }, T0), { ok: false, reason: 'busy' });   // Adaption's 25/min holds 5
  const e = new QuotaBook({}, 1000, 10000000, 100);   // ADAPTION_RPM raised → more interviews
  for (let i = 0; i < 24; i++) assert.equal(e.admitInterview({ id: `j${i}`, paid: true }, T0).ok, true);
  const d = new QuotaBook({}, 10000000);
  for (let i = 0; i < 3; i++) d.admitInterview({ id: `f${i}` }, T0);
  assert.deepEqual(d.admitInterview({ id: 'f3' }, T0), { ok: false, reason: 'busy' });   // free providers: still 3
});

test('a reservation that produced nothing is given back (refusals under load must not use up the day)', () => {
  const book = new QuotaBook({}, 1_000_000);
  const r = book.reserve({ key: 'Groq/m', provider: 'Groq', tokens: 7000, share: 'trial' }, T0);
  assert.equal(r.ok, true);
  assert.equal(r.from, 'trial');
  assert.equal(book.used.trial, 7000);
  book.release({ provider: 'Groq', tokens: 7000, from: r.from, day: r.day }, T0);
  assert.equal(book.used.trial, 0);
  assert.equal(book.byProvider.Groq, 0);
  // a reservation from yesterday is not taken off today's count
  const y = book.reserve({ key: 'Groq/m', provider: 'Groq', tokens: 5000, share: 'hints' }, T0);
  book.release({ provider: 'Groq', tokens: 5000, from: y.from, day: y.day }, T0 + 86400000);
  assert.equal(book.used.hints, 0);   // the new day started from 0 anyway
  // the paid credit's guard too
  const p = book.reserve({ key: 'Adaption/q', provider: 'Adaption', tokens: 3000, share: 'paid' }, T0 + 86400000);
  book.release({ provider: 'Adaption', tokens: 3000, from: p.from, day: p.day }, T0 + 86400000);
  assert.equal(book.used.paid, 0);
});

test('openStream: 300 refused attempts leave the day\'s budget untouched; a success still counts', async () => {
  const { openStream } = await import('../backend/src/providers.js');
  const { quotaClient } = await import('../backend/src/quota.js');
  const realFetch = globalThis.fetch;
  let refuse = true;
  globalThis.fetch = async url => String(url).endsWith('/models') ? Response.json({ data: [{ id: 'openai/gpt-oss-120b' }] })
    : refuse ? new Response(JSON.stringify({ error: { message: 'server overloaded' } }), { status: 503 })
    : new Response('data: {"choices":[{"delta":{"content":"x"},"finish_reason":"stop"}]}\n\n', { status: 200 });
  try {
    const env = { GROQ_API_KEY: 'k', PROVIDER_ORDER: 'groq', QUOTA_DAILY_TOKENS: '1000000' };
    for (let i = 0; i < 300; i++) await openStream(env, 'prompt', { maxTokens: 4000, share: 'trial' }).catch(() => {});
    assert.equal((await quotaClient(env).snapshot()).used.trial, 0);
    refuse = false;
    await openStream(env, 'prompt', { maxTokens: 4000, share: 'trial' });
    assert.ok((await quotaClient(env).snapshot()).used.trial > 4000);
  } finally { globalThis.fetch = realFetch; }
});

test('hints, Fix and scorecards: Groq first; Adaption right after Groq (before slower free models); translations never', async () => {
  const { openStream } = await import('../backend/src/providers.js');
  const realFetch = globalThis.fetch;
  let groqUp = true; const sent = [];
  globalThis.fetch = async (url, init = {}) => { url = String(url);
    if (url.endsWith('/models')) return Response.json({ data: [{ id: 'openai/gpt-oss-120b' }, { id: 'openai/gpt-oss-20b' }] });
    if (url.includes('relay')) sent.push(JSON.parse(init.body));
    if (!url.includes('relay') && !groqUp) return new Response(JSON.stringify({ error: { message: 'overloaded' } }), { status: 503 });
    return new Response('data: {"choices":[{"delta":{"content":"x"},"finish_reason":"stop"}]}\n\n', { status: 200 }); };
  const geminiAndWorkersAI = { GEMINI_API_KEY: 'k', AI: { run: async () => new ReadableStream({ start(c) { c.close(); } }) } };
  try {
    const env = { GROQ_API_KEY: 'k', PROVIDER_ORDER: 'groq,workersai,gemini', ...geminiAndWorkersAI,
                  ADAPTION_RELAY_URL: 'https://relay.test/api', ADAPTION_RELAY_SECRET: 's'.repeat(64) };
    for (const tier of ['main', 'hard', 'judge']) {
      groqUp = true;
      assert.match((await openStream(env, 'p', { tier, share: 'trial', maxTokens: 4500 })).label, /Groq/, tier);
      groqUp = false;
      assert.match((await openStream(env, 'p', { tier, share: 'trial', maxTokens: 4500 })).label, /Adaption/, tier);   // before Workers AI / Gemini
    }
    // Adaption never thinks (thinking overflowed the relay's 8,000-token cap and replies came back empty)
    assert.deepEqual(sent.map(b => b.reasoning_effort), ['none', 'none', 'none']);
    assert.ok(sent.every(b => b.max_tokens <= 8000));
    groqUp = false;
    const t = await openStream(env, 'p', { tier: 'fast', share: 'hints', maxTokens: 1500 }).catch(() => ({ label: 'refused' }));
    assert.doesNotMatch(t.label, /Adaption/);   // translations stay on the free models
  } finally { globalThis.fetch = realFetch; }
});

// Adaption: 25 requests a minute for the whole account — running interviews keep their share
test('Adaption requests per minute: interviews keep ~4 a minute each, Check speed and hints use the rest', () => {
  const b = new QuotaBook({}, 1000, 10000000, 25);
  const paid = (tier, t = T0) => b.reserve({ key: 'Adaption/q', provider: 'Adaption', tokens: 1000, share: 'paid', tier }, t);
  for (let i = 0; i < 5; i++) b.admitInterview({ id: `i${i}`, paid: true }, T0);   // 5 interviews hold 20
  let speed = 0; while (paid('speed').ok) speed++;
  assert.equal(speed, 5);                                                 // only what the interviews don't need
  assert.deepEqual(paid('speed'), { ok: false, reason: 'paid_minute' });
  let turns = 0; while (paid('interview').ok) turns++;
  assert.equal(turns, 20);                                                // interviews still get their 20
  assert.equal(paid('interview').ok, false);                              // 25 in a minute: Adaption would refuse
  assert.equal(paid('speed', T0 + 61000).ok, true);                       // a minute later: free again
  const idle = new QuotaBook({}, 1000, 10000000, 25);                     // no interviews: all 25 for others
  let n = 0; while (idle.reserve({ key: 'A/q', provider: 'Adaption', tokens: 10, share: 'paid', tier: 'main' }, T0).ok) n++;
  assert.equal(n, 25);
});
