// relay/adaption-relay.js: only the LeetHint server (with the secret) can spend the credit — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, sameSecret, MAX_TOKENS } from '../relay/adaption-relay.js';

const SECRET = 'x'.repeat(40);
const env = { key: 'adaption-key', secret: SECRET };
const req = (body, auth = `Bearer ${SECRET}`, path = '/v1/chat/completions') => new Request(`https://relay.test${path}`, {
  method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body)
});
const fakeAdaption = () => {
  const calls = [];
  const f = async (url, init) => { calls.push({ url, auth: init.headers.Authorization, body: JSON.parse(init.body) });
    return new Response('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n', { headers: { 'Content-Type': 'text/event-stream' } }); };
  return { f, calls };
};

test('forwards an allowed interview request to Adaption with the real key and streams the reply', async () => {
  const { f, calls } = fakeAdaption();
  const r = await handle(req({ model: 'qwen3.5-397b', messages: [{ role: 'user', content: 'hi' }], stream: true, max_tokens: 4000 }), env, f);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Hi/);
  assert.equal(calls[0].url, 'https://api.prod.adaptionlabs.ai/api/v1/chat/completions');
  assert.equal(calls[0].auth, 'Bearer adaption-key');
  assert.equal(calls[0].body.max_tokens, 4000);
});

test('refuses a wrong or missing secret, other models, other paths, and caps max_tokens', async () => {
  const { f, calls } = fakeAdaption();
  assert.equal((await handle(req({ model: 'qwen3.5-397b' }, 'Bearer wrong'), env, f)).status, 401);
  assert.equal((await handle(req({ model: 'qwen3.5-397b' }, ''), env, f)).status, 401);
  assert.equal((await handle(req({ model: 'some-expensive-model' }), env, f)).status, 400);
  assert.equal((await handle(req({ model: 'qwen3.5-397b' }, undefined, '/v1/other'), env, f)).status, 404);
  assert.equal((await handle(req('not json'), env, f)).status, 400);
  assert.equal(calls.length, 0, 'nothing refused reaches Adaption');
  await handle(req({ model: 'glm-5.3-flash', max_tokens: 999999 }), env, f);
  assert.equal(calls[0].body.max_tokens, MAX_TOKENS);
});

test('a relay without its settings (or with a short secret) refuses everything', async () => {
  const { f } = fakeAdaption();
  assert.equal((await handle(req({ model: 'qwen3.5-397b' }, 'Bearer short'), { key: 'k', secret: 'short' }, f)).status, 503);
  assert.equal((await handle(req({ model: 'qwen3.5-397b' }), { secret: SECRET }, f)).status, 503);
  const h = await handle(new Request('https://relay.test/health'), env, f);
  assert.deepEqual(await h.json(), { ok: true, configured: true });
});

test('sameSecret', () => {
  assert.equal(sameSecret('abc', 'abc'), true);
  assert.equal(sameSecret('abc', 'abd'), false);
  assert.equal(sameSecret('abc', 'abcd'), false);
  assert.equal(sameSecret('', ''), false);
});
