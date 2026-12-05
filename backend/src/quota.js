// backend/src/quota.js — ONE global view of the AI providers' free-tier limits.
//
// Every Worker copy used to keep its own token buckets and "daily limit hit"
// pauses in memory, so 50 copies each believed they had Groq's whole
// per-minute budget. QuotaKeeper (a single Durable Object) now holds them for
// all copies:
//   • per-model tokens/minute buckets, as the providers' refusals and
//     rate-limit headers report them — every copy orders its models by them
//     (models with room first). A success doesn't lower the bucket: Groq
//     counts max_tokens up front and refunds the unused part later, so
//     subtracting it made the best model look busy for ~35 s after every
//     request and sent hints to weaker models
//   • before each attempt a request reserves estimateTokens(prompt) +
//     maxTokens from the day's budget; refused → the caller tries its next model
//   • daily pauses for models/providers whose daily allowance is used up
//   • the day's token budget, split 70% hints/translations (cache misses),
//     25% trials (Fix, mock interviews), 5% reserve (overflow for hints only)
//   • admission of free trial interviews (≈60k tokens each, ≤3 at once)
//
// Without the QUOTA binding (local tests, or before the first deploy with it)
// the same book runs in this Worker copy's memory — exactly the old behaviour.

export const SHARES = { hints: 0.70, trial: 0.25, reserve: 0.05 };
const DEFAULT_DAILY_TOKENS = 3_000_000;   // all free providers together; QUOTA_DAILY_TOKENS overrides
export const INTERVIEW_TOKENS = 60_000;   // what one trial interview costs, roughly
export const MAX_TRIAL_INTERVIEWS = 3;    // running at the same time (free providers only)
// Adaption allows 25 requests a MINUTE for the whole account, every model together
// (x-ratelimit-limit, measured 2026-12-03); ADAPTION_RPM overrides when the limit is raised.
// A running interview asks about 4 times a minute, so that much is kept free for each one;
// Check speed and the hints backup only use what is left.
export const DEFAULT_ADAPTION_RPM = 25;
export const INTERVIEW_RPM = 4;
export const maxPaidInterviews = rpm => Math.max(1, Math.floor(rpm / INTERVIEW_RPM) - 1);   // 25 → 5 (room left for Check speed)
export const MAX_PAID_INTERVIEWS = maxPaidInterviews(DEFAULT_ADAPTION_RPM);
const DEFAULT_PAID_DAILY_TOKENS = 10_000_000;   // spending guard for the paid credit; ADAPTION_DAILY_TOKENS overrides
// An open interview reaches the server at least every 3 min (the idle nudge), so 10 silent
// minutes = the panel was closed: its slot goes to the next person (only 5 slots, see above)
export const INTERVIEW_IDLE_MS = 10 * 60 * 1000;

const utcDay = now => new Date(now).toISOString().slice(0, 10);

// The bookkeeping itself — pure, so it can be tested and run anywhere
export class QuotaBook {
  constructor(saved = {}, dailyTokens = DEFAULT_DAILY_TOKENS, paidDailyTokens = DEFAULT_PAID_DAILY_TOKENS, paidRpm = DEFAULT_ADAPTION_RPM) {
    this.dailyTokens = dailyTokens;
    this.paidDailyTokens = paidDailyTokens;
    this.paidRpm = paidRpm;
    this.paidCalls = [];                                        // Adaption requests in the last minute: { at, interview }
    this.buckets = new Map();                                   // "Provider/model" → { remaining, limit, at }
    this.paused = new Map(Object.entries(saved.paused || {}));  // "Provider/model" or "Provider" → until (ms)
    this.day = saved.day || '';
    this.used = { hints: 0, trial: 0, reserve: 0, paid: 0, ...saved.used };
    this.byProvider = { ...saved.byProvider };                  // today's reserved tokens per provider
    this.interviews = new Map(Object.entries(saved.interviews || {}));   // interviewId → lastSeen
  }

  rollDay(now) {
    const d = utcDay(now);
    if (d === this.day) return;
    this.day = d;
    this.used = { hints: 0, trial: 0, reserve: 0, paid: 0 };
    this.byProvider = {};
  }

  shareLeft(share, now) {
    this.rollDay(now);
    const own = this.dailyTokens * SHARES[share] - this.used[share];
    const reserve = share === 'hints' ? this.dailyTokens * SHARES.reserve - this.used.reserve : 0;
    return Math.max(0, own) + Math.max(0, reserve);
  }

  // → { ok: true } or { ok: false, reason: 'daily_share' | 'paused' }
  reserve({ key, provider, tokens, share = 'hints', tier = '' }, now = Date.now()) {
    this.rollDay(now);
    if (this.paused.get(key) > now || this.paused.get(provider) > now) return { ok: false, reason: 'paused' };
    // The paid credit has its own daily spending guard, separate from the free shares
    if (share === 'paid') {
      if (this.used.paid + tokens > this.paidDailyTokens) return { ok: false, reason: 'paid_daily' };
      // its per-minute request limit, shared by every user: interviews first
      if (!this.paidSlot(tier === 'interview', now)) return { ok: false, reason: 'paid_minute' };
      this.used.paid += tokens;
      if (provider) this.byProvider[provider] = (this.byProvider[provider] || 0) + tokens;
      return { ok: true, from: 'paid', day: this.day };
    }
    // The day's share: hints may borrow the reserve once their own 70% is gone
    const ownLeft = this.dailyTokens * SHARES[share] - this.used[share];
    let from = share;
    if (ownLeft < tokens) {
      if (share === 'hints' && this.dailyTokens * SHARES.reserve - this.used.reserve >= tokens) from = 'reserve';
      else return { ok: false, reason: 'daily_share' };
    }
    this.used[from] += tokens;
    if (provider) this.byProvider[provider] = (this.byProvider[provider] || 0) + tokens;
    return { ok: true, from, day: this.day };
  }
  // One Adaption request this minute? Interview turns may use the whole limit; everything
  // else leaves INTERVIEW_RPM free for each running interview (minus what it already used)
  paidSlot(interview, now) {
    this.paidCalls = this.paidCalls.filter(c => now - c.at < 60000);
    for (const [k, seen] of this.interviews) if (now - seen > INTERVIEW_IDLE_MS) this.interviews.delete(k);
    const used = this.paidCalls.length;
    const held = interview ? 0 : Math.max(0, this.interviews.size * INTERVIEW_RPM - this.paidCalls.filter(c => c.interview).length);
    if (used + held >= this.paidRpm) return false;
    this.paidCalls.push({ at: now, interview });
    return true;
  }

  // A reserved attempt that produced nothing (the provider refused, errored or never
  // answered) gives its tokens back. Without this, every 429 under load used up part of
  // the day's budget, and after a few hundred refusals everyone got "used up for today".
  release({ provider, tokens, from, day }, now = Date.now()) {
    this.rollDay(now);
    if (!(tokens > 0) || day !== this.day || !(from in this.used)) return { ok: true };
    this.used[from] = Math.max(0, this.used[from] - tokens);
    if (provider && this.byProvider[provider]) this.byProvider[provider] = Math.max(0, this.byProvider[provider] - tokens);
    return { ok: true };
  }

  // What a provider's reply headers / 429 message said about a bucket
  record({ key, remaining, limit }, now = Date.now()) {
    if (!Number.isFinite(remaining)) return;
    const prev = this.buckets.get(key);
    this.buckets.set(key, { remaining, limit: Number.isFinite(limit) ? limit : prev?.limit, at: now });
  }

  pause({ key, until }) { this.paused.set(key, until); }

  // Free trial interviews: a new one only while fewer than 3 run and the
  // trial share still holds a whole interview. → { ok, reason? }
  // paid: the Adaption credit is set — then up to MAX_PAID_INTERVIEWS at once, paid for by
  // its daily guard; the free trial share is the fallback once that is used up
  admitInterview({ id, paid = false }, now = Date.now()) {
    for (const [k, seen] of this.interviews) if (now - seen > INTERVIEW_IDLE_MS) this.interviews.delete(k);
    if (this.interviews.has(id)) { this.interviews.set(id, now); return { ok: true }; }
    this.rollDay(now);
    const paidRoom = paid && this.paidDailyTokens - this.used.paid >= INTERVIEW_TOKENS;
    if (this.interviews.size >= (paidRoom ? maxPaidInterviews(this.paidRpm) : MAX_TRIAL_INTERVIEWS)) return { ok: false, reason: 'busy' };
    if (!paidRoom && this.shareLeft('trial', now) < INTERVIEW_TOKENS) return { ok: false, reason: 'daily_share' };
    this.interviews.set(id, now);
    return { ok: true };
  }
  touchInterview({ id }, now = Date.now()) { if (this.interviews.has(id)) this.interviews.set(id, now); }
  endInterview({ id }) { this.interviews.delete(id); }

  snapshot(_args = {}, now = Date.now()) {
    this.rollDay(now);
    return {
      buckets: Object.fromEntries(this.buckets),
      paused: Object.fromEntries([...this.paused].filter(([, until]) => until > now)),
      day: this.day, used: { ...this.used }, byProvider: { ...this.byProvider },
      dailyTokens: this.dailyTokens, paidDailyTokens: this.paidDailyTokens, paidLeft: Math.max(0, this.paidDailyTokens - this.used.paid),
      left: Object.fromEntries(Object.keys(SHARES).map(s => [s, Math.max(0, this.dailyTokens * SHARES[s] - this.used[s])])),
      interviewsRunning: this.interviews.size
    };
  }

  // What survives the Durable Object being evicted (buckets refill within a minute anyway)
  saved() {
    return { day: this.day, used: this.used, byProvider: this.byProvider,
             paused: Object.fromEntries(this.paused), interviews: Object.fromEntries(this.interviews) };
  }
}

const OPS = ['reserve', 'release', 'record', 'pause', 'admitInterview', 'touchInterview', 'endInterview', 'snapshot'];

// The Durable Object — one instance (idFromName('global')) for the whole Worker.
// It only does map lookups: well inside the free plan's limits.
export class QuotaKeeper {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.book = null;
    this.dailyTokens = Number(env.QUOTA_DAILY_TOKENS) || DEFAULT_DAILY_TOKENS;
    this.paidDailyTokens = Number(env.ADAPTION_DAILY_TOKENS) || DEFAULT_PAID_DAILY_TOKENS;
    this.paidRpm = Number(env.ADAPTION_RPM) || DEFAULT_ADAPTION_RPM;
  }

  async fetch(request) {
    if (!this.book) this.book = new QuotaBook(await this.ctx.storage.get('book') || {}, this.dailyTokens, this.paidDailyTokens, this.paidRpm);
    const op = new URL(request.url).pathname.slice(1);
    if (!OPS.includes(op)) return new Response('unknown op', { status: 404 });
    const args = request.method === 'POST' ? await request.json() : {};
    const out = this.book[op](args, Date.now()) ?? { ok: true };
    if (op !== 'snapshot' && op !== 'record') await this.ctx.storage.put('book', this.book.saved());
    return Response.json(out);
  }
}

// The client every Worker copy uses: the Durable Object when bound, else a
// book in this copy's memory. Never throws — a quota hiccup must not take
// hint generation down with it (it then behaves like the old per-copy limits).
const localBooks = new WeakMap();
export function quotaClient(env) {
  if (!env.QUOTA) {
    let book = localBooks.get(env);
    if (!book) localBooks.set(env, book = new QuotaBook({}, Number(env.QUOTA_DAILY_TOKENS) || DEFAULT_DAILY_TOKENS,
                                                   Number(env.ADAPTION_DAILY_TOKENS) || DEFAULT_PAID_DAILY_TOKENS, Number(env.ADAPTION_RPM) || DEFAULT_ADAPTION_RPM));
    return Object.fromEntries(OPS.map(op => [op, async args => book[op](args || {}, Date.now()) ?? { ok: true }]));
  }
  const stub = env.QUOTA.get(env.QUOTA.idFromName('global'));
  const call = async (op, args) => {
    try {
      const res = await stub.fetch(`https://quota/${op}`, { method: 'POST', body: JSON.stringify(args || {}) });
      return await res.json();
    } catch (e) {
      console.warn(`quota ${op} failed:`, e.message);
      return op === 'snapshot' ? { buckets: {}, paused: {} } : { ok: true };
    }
  };
  return Object.fromEntries(OPS.map(op => [op, args => call(op, args)]));
}
