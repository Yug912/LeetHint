// Mock interviews on the Adaption credit; everything else never touches it — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from './helpers/fake-d1.mjs';

const calls = [];
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.endsWith('/models')) return Response.json({ data: [{ id: 'openai/gpt-oss-120b' }] });
  calls.push({ url: u, body: init?.body ? JSON.parse(init.body) : null });
  return new Response('data: {"choices":[{"delta":{"content":"---HINT1--- a ---HINT2--- b ---HINT3--- c ---HINT4--- d\\nHi, tell me your approach."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
};
const { default: worker } = await import('../backend/src/index.js?adaption-iv');
const problem = { slug: 'two-sum', title: 'Two Sum', difficulty: 'Easy', description: 'Find two numbers.' };
const post = (env, body) => worker.fetch(new Request('https://api.test/v1/generate', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'chrome-extension://test', 'X-LeetHint-Install': '11111111-1111-4111-8111-111111111111' },
  body: JSON.stringify(body)
}), env, { waitUntil() {} });

test('with ADAPTION_API_KEY: interview turns go to Adaption (Qwen3.5-397B, low thinking); hints never do', async () => {
  const env = { ADAPTION_API_KEY: 'k', GROQ_API_KEY: 'g', PROVIDER_ORDER: 'groq', DB: fakeD1() };
  calls.length = 0;
  const r = await post(env, { action: 'interview_turn', problem, interview: { interviewId: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001', event: 'start', history: [] } });
  await r.text();
  assert.equal(r.status, 200);
  assert.match(calls[0].url, /adaptionlabs\.ai/);
  assert.equal(calls[0].body.model, 'qwen3.5-397b');
  assert.equal(calls[0].body.reasoning_effort, 'low');
  calls.length = 0;
  await (await post(env, { action: 'hints', problem })).text();
  assert.ok(calls.length > 0 && calls.every(c => !/adaptionlabs/.test(c.url)), 'hints must not use the paid credit');
});

test('without the key nothing changes: interviews use the free providers', async () => {
  const env = { GROQ_API_KEY: 'g', PROVIDER_ORDER: 'groq', DB: fakeD1() };
  calls.length = 0;
  await (await post(env, { action: 'interview_turn', problem, interview: { interviewId: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002', event: 'start', history: [] } })).text();
  assert.ok(calls.length > 0 && calls.every(c => !/adaptionlabs/.test(c.url)));
});
