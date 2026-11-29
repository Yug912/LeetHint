// tools/adaption-proxy.mjs — a tiny local stand-in for the Worker's
// POST /v1/generate that sends the pre-fill's prompts to Adaption Labs.
//
// Why: Adaption refuses every request that comes from a Cloudflare Worker
// (Workers add a CF-Worker header; Adaption answers an empty 403), so the
// pre-fill calls it from this Mac instead. The LIVE extension never uses this:
// the live Worker has no Adaption key and Adaption isn't in its provider list.
//
// The prompt is built by the Worker's own requestPrompt() — byte for byte the
// prompt the Worker would send — and Adaption's stream is passed through as is
// (the pre-fill client reads it like a Groq stream). No cache: every reply is new.
//
//   node tools/adaption-proxy.mjs [--port 8789] [--model glm-5.2]
//   node tools/prefill.mjs --worker http://localhost:8789 ...
//
// Key: ADAPTION_API_KEY in backend/.dev.vars (gitignored; never printed).

import http from 'node:http';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { requestPrompt } = await import('../backend/src/index.js');
const { TEMPERATURE } = await import('../backend/src/providers.js');
const { WORKER_VERSION } = await import('../backend/src/version.js');
const { PROMPT_VERSION } = await import('../shared/prompts.js');

export const ENDPOINT = 'https://api.prod.adaptionlabs.ai/api/v1/chat/completions';
// Adaption returns at most 16,384 tokens per reply — thinking included (measured
// 2026-11-27: finish "length" at exactly 16384 whatever max_tokens says)
export const MAX_TOKENS = 16384;
// The retry after a reply that was all thinking and no answer
export const BRIEF = 'Think efficiently and keep your reasoning short: you must leave room to write the complete answer.';

const arg = (name, def) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : def; };
const port = Number(arg('--port', 8789));
const model = arg('--model', process.env.ADAPTION_MODEL || 'glm-5.2');
// The retry after an all-thinking, no-answer reply goes to a model that thinks
// briefly (see RETRY_MODEL): glm-5.2 ignores reasoning_effort "low" and Adaption rejects the
// switches that turn thinking off (tested 2026-11-28), so asking it again
// rarely fits. The answer still has to compile, pass LeetCode's examples and
// the optimality review like any other.
// 2026-11-28: deepseek-v4-flash and gemma-4-31b-it ALSO think until the cap on
// Hard hints (49k / 34k chars, no answer); glm-5.3-flash answered fully in 23 s.
export const RETRY_MODEL = 'glm-5.3-flash';
const retryModel = arg('--retry-model', process.env.ADAPTION_RETRY_MODEL || RETRY_MODEL);

export function readKey(file = join(ROOT, 'backend', '.dev.vars')) {
  const m = readFileSync(file, 'utf8').match(/^ADAPTION_API_KEY=(.+)$/m);
  if (!m) throw new Error('ADAPTION_API_KEY is missing from backend/.dev.vars');
  return m[1].trim();
}

// A /v1/generate body → the request Adaption gets (exported for tests)
// note: an extra instruction from the pre-fill (X-Prefill-Note), e.g. "use the
// optimal approach" after the optimality review — appended to the Worker's prompt
// lowEffort (the client's retry after an empty reply): less thinking, so the answer fits
export function adaptionRequest(body, { key, model, retryModel = RETRY_MODEL, note = '', stream = true }) {
  const low = body.lowEffort === true;
  if (low && retryModel) model = retryModel;
  const notes = [note, low ? BRIEF : ''].filter(Boolean).join('\n\n');
  const prompt = (body.rawPrompt != null ? String(body.rawPrompt) : requestPrompt(body).prompt) + (notes ? `\n\n${notes}` : '');
  return {
    url: ENDPOINT,
    init: {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], temperature: TEMPERATURE, max_tokens: MAX_TOKENS, ...(low ? { reasoning_effort: 'low' } : {}), stream, ...(stream ? { stream_options: { include_usage: true } } : {}) })
    }
  };
}

const json = (res, status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

// Adaption's per-user rate limit ("retry after 60 seconds") and a dropped
// connection are waited out here (up to 3 times), so the pre-fill sees a
// slower answer instead of a failed problem
const wait = ms => new Promise(r => setTimeout(r, ms));
async function sendWithRetry(request, tries = 4) {
  for (let i = 1; ; i++) {
    let up;
    try { up = await fetch(request.url, { ...request.init, signal: AbortSignal.timeout(25 * 60000) }); }   // long thinking + a long reply
    catch (e) {
      if (i >= tries) throw e;
      console.log(`Adaption: ${e.cause?.code || e.message} — retrying in 10 s (${i}/${tries - 1})`);
      await wait(10000); continue;
    }
    if (up.status !== 429 || i >= tries) return up;
    const secs = Number(up.headers.get('retry-after')) || Number((await up.text()).match(/retry after (\d+)/i)?.[1]) || 60;
    console.log(`Adaption: rate limit — waiting ${secs} s (${i}/${tries - 1})`);
    await wait((secs + 2) * 1000);
  }
}

// Tokens used since the proxy started (GET /usage) — Adaption bills per token
const usage = { requests: 0, prompt_tokens: 0, completion_tokens: 0 };
function count(u) {
  if (!u) return;
  usage.requests++;
  usage.prompt_tokens += u.prompt_tokens || 0;
  usage.completion_tokens += u.completion_tokens || 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Last line of defence: log and keep serving the other requests
  process.on('uncaughtException', e => console.log(`proxy: unexpected error (kept running): ${e.cause?.code || e.message}`));
  const key = readKey();
  http.createServer(async (req, res) => {
    try {
      if (req.method === 'GET' && req.url === '/health') {
        return json(res, 200, { ok: true, version: WORKER_VERSION, promptVersion: PROMPT_VERSION, providers: ['Adaption'], model });
      }
      if (req.method === 'GET' && req.url === '/usage') return json(res, 200, usage);
      const raw_ = req.url === '/v1/raw';   // the pre-fill's own prompt (optimality review), whole reply as JSON
      if (req.method !== 'POST' || (req.url !== '/v1/generate' && !raw_)) return json(res, 404, { error: 'not_found' });
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (raw.length > 80000) return json(res, 413, { error: 'too_large' }); }
      let request;
      try {
        const body = JSON.parse(raw);
        if (raw_ && typeof body.prompt !== 'string') throw new Error('No prompt.');
        const note = decodeURIComponent(String(req.headers['x-prefill-note'] || ''));
        request = adaptionRequest(raw_ ? { rawPrompt: body.prompt, lowEffort: body.lowEffort === true } : body, { key, model, retryModel, note, stream: !raw_ });
      }
      catch (e) { return json(res, e.status || 400, { error: 'bad_request', message: e.message }); }
      const up = await sendWithRetry(request);
      if (!up.ok) {
        const text = (await up.text()).replace(/\s+/g, ' ').slice(0, 200);
        console.log(`Adaption (${model}) refused: ${up.status} ${text}`);
        // 429/5xx stay 429/5xx so the pre-fill treats them as "busy, retry later"
        return json(res, up.status === 429 || up.status >= 500 ? up.status : 502,
                    { error: up.status === 429 ? 'busy' : 'provider_error', message: `Adaption ${up.status}: ${text}` });
      }
      if (raw_) {
        const r = await up.json();
        count(r.usage);
        const c = r.choices?.[0] || {};
        let text = c.message?.content || '';
        // After a very long think this model sometimes leaves the answer empty and
        // ends its reasoning with the JSON instead — the review asks only for that JSON
        if (!text.includes('{"tc"')) {
          const inThinking = [...String(c.message?.reasoning_content || '').matchAll(/\{"tc"[^{}]*\}/g)].pop()?.[0];
          console.log(`review reply without JSON (finish ${c.finish_reason}, ${text.length} chars, ${(c.message?.reasoning_content || '').length} chars of thinking)` +
                      (inThinking ? ' — using the JSON at the end of its thinking' : ''));
          if (inThinking) text = inThinking;
        }
        return json(res, 200, { text });
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-LeetHint-Format': 'openai', 'X-LeetHint-Model': `Adaption/${model}`, 'X-LeetHint-Cache': 'MISS' });
      // Passed through untouched; the last chunk's "usage" is counted for the credit log
      let tail = '';
      const stream = Readable.fromWeb(up.body);
      stream.on('data', c => { tail = (tail + c.toString()).slice(-4000); });
      stream.on('end', () => { const m = [...tail.matchAll(/"usage":(\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\})/g)].pop(); if (m) { try { count(JSON.parse(m[1])); } catch {} } });
      // A network error mid-reply (e.g. ETIMEDOUT) ends this one reply, never the proxy
      stream.on('error', e => { console.log(`Adaption (${model}) stream error: ${e.cause?.code || e.message}`); res.destroy(e); });
      stream.pipe(res);
    } catch (e) {
      console.log(`proxy error: ${e.message}`);
      if (!res.headersSent) json(res, 502, { error: 'provider_error', message: e.message }); else res.end();
    }
  }).listen(port, '127.0.0.1', () => console.log(`Adaption proxy on http://localhost:${port} · model ${model}`));
}
