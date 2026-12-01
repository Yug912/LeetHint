// relay/adaption-relay.js — forwards LeetHint's mock-interview requests to Adaption.
//
// Why: Adaption refuses requests coming from Cloudflare Workers (HTTP 403), so the
// LeetHint server (backend/src/providers.js) sends them here instead, and this relay
// (on Vercel — AWS, outside Cloudflare) calls Adaption and streams the reply back.
// Deploy: cd relay && npx vercel deploy --prod   (relay/api/ holds Vercel's routes)
//
// Settings (environment variables on Vercel — never in this file):
//   ADAPTION_API_KEY  the Adaption key (the $2,000 credit)
//   RELAY_SECRET      a long random password; the LeetHint server sends it as
//                     "Authorization: Bearer <RELAY_SECRET>" (its ADAPTION_RELAY_SECRET)
//
// Only the LeetHint server knows RELAY_SECRET, so nobody else can spend the credit
// through this relay. Only the interview models are allowed, and replies are capped.

const ADAPTION = 'https://api.prod.adaptionlabs.ai/api/v1/chat/completions';
export const ALLOWED_MODELS = ['qwen3.5-397b', 'glm-5.3-flash'];
export const MAX_TOKENS = 8000;
const MAX_BODY = 256 * 1024;

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Compares without stopping at the first different character (no timing hints)
export function sameSecret(a, b) {
  a = String(a || ''); b = String(b || '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0 && a.length > 0;
}

// env: { key, secret } · fetchImpl: for tests
export async function handle(req, env, fetchImpl = fetch) {
  const url = new URL(req.url);
  // Vercel serves these under /api: /api/health and /api/v1/chat/completions
  if (req.method === 'GET' && /\/health$/.test(url.pathname)) return json(200, { ok: true, configured: !!(env.key && env.secret) });
  if (req.method !== 'POST' || !/\/v1\/chat\/completions$/.test(url.pathname)) return json(404, { error: 'not found' });
  if (!env.key || !env.secret || env.secret.length < 32) return json(503, { error: 'relay not configured' });
  const auth = req.headers.get('Authorization') || '';
  if (!sameSecret(auth.replace(/^Bearer\s+/i, ''), env.secret)) return json(401, { error: 'unauthorized' });

  const text = await req.text();
  if (text.length > MAX_BODY) return json(413, { error: 'request too large' });
  let body;
  try { body = JSON.parse(text); } catch { return json(400, { error: 'bad JSON' }); }
  if (!ALLOWED_MODELS.includes(body?.model)) return json(400, { error: 'model not allowed' });
  body.max_tokens = Math.min(Number(body.max_tokens) || MAX_TOKENS, MAX_TOKENS);

  const up = await fetchImpl(ADAPTION, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: req.signal
  });
  // The reply streams straight through (the interviewer starts speaking sooner)
  return new Response(up.body, {
    status: up.status,
    headers: { 'Content-Type': up.headers.get('Content-Type') || 'application/json', 'Cache-Control': 'no-store' }
  });
}

// Vercel route handlers call this (relay/api/…)
export const fromEnv = req => handle(req, { key: process.env.ADAPTION_API_KEY, secret: process.env.RELAY_SECRET })
  .catch(e => json(502, { error: `relay: ${e.message}` }));
