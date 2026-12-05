// The local Adaption proxy sends the Worker's exact prompt — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptionRequest, ENDPOINT, MAX_TOKENS } from '../tools/adaption-proxy.mjs';
import { buildPrompt } from '../shared/prompts.js';
import { requestPrompt } from '../backend/src/index.js';

const problem = { slug: 'two-sum', title: 'Two Sum', difficulty: 'Easy', problemNumber: '1', description: 'Find two numbers.', topicTags: ['Array'], officialHints: [], cppSnippet: 'class Solution {};' };

test('the proxy sends the same prompt the Worker builds, streamed, to Adaption', () => {
  const r = adaptionRequest({ action: 'hints', problem }, { key: 'k', model: 'glm-5.2' });
  const body = JSON.parse(r.init.body);
  assert.equal(r.url, ENDPOINT);
  assert.equal(r.init.headers.Authorization, 'Bearer k');
  assert.equal(body.model, 'glm-5.2');
  assert.equal(body.stream, true);
  assert.equal(body.max_tokens, MAX_TOKENS);
  assert.equal(body.messages[0].content, requestPrompt({ action: 'hints', problem }).prompt);
  assert.equal(body.messages[0].content, buildPrompt('hints', problem, '', {}));
});

test('a bad request is refused before anything is sent', () => {
  assert.throws(() => adaptionRequest({ action: 'nope', problem }, { key: 'k', model: 'm' }), /Unknown action/);
  assert.throws(() => adaptionRequest({ action: 'fix', problem }, { key: 'k', model: 'm' }), /No code/);
});

test('on the live Worker, Adaption (paid credit) answers mock-interview turns and AI Check speed, and backs up Groq for hints, Fix and scorecards, from its own budget', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../backend/src/providers.js', import.meta.url), 'utf8');
  assert.match(src, /onlyTiers: \['interview', 'speed'\]/);
  assert.match(src, /backupFor: \{ tiers: \['main', 'hard', 'judge'\], after: 'Groq' \}/);   // hints, Fix, scorecards: right after Groq
  assert.match(src, /share: c\.cfg\.paid \? 'paid' : share/);
  assert.doesNotMatch(readFileSync(new URL('../backend/wrangler.toml', import.meta.url), 'utf8'), /ADAPTION_API_KEY\s*=/);   // a secret, never a var
});

test('a note is appended to the prompt; a raw prompt is sent as is, without streaming', () => {
  const withNote = JSON.parse(adaptionRequest({ action: 'hints', problem }, { key: 'k', model: 'm', note: 'Use a trie.' }).init.body);
  assert.ok(withNote.messages[0].content.endsWith('\n\nUse a trie.'));
  assert.deepEqual(withNote.stream_options, { include_usage: true });
  const raw = JSON.parse(adaptionRequest({ rawPrompt: 'Review this.' }, { key: 'k', model: 'm', stream: false }).init.body);
  assert.equal(raw.messages[0].content, 'Review this.');
  assert.equal(raw.stream, false);
});

test('the retry after an empty reply thinks less: reasoning_effort low + a brevity note; the cap is 16,384', () => {
  const low = JSON.parse(adaptionRequest({ action: 'hints', problem, lowEffort: true }, { key: 'k', model: 'm' }).init.body);
  assert.equal(low.reasoning_effort, 'low');
  assert.match(low.messages[0].content, /keep your reasoning short/);
  const normal = JSON.parse(adaptionRequest({ action: 'hints', problem }, { key: 'k', model: 'm' }).init.body);
  assert.equal(normal.reasoning_effort, undefined);
  assert.equal(normal.max_tokens, 16384);
});

test('the retry after an all-thinking reply goes to the brief-thinking Adaption model (still Adaption)', async () => {
  const { RETRY_MODEL } = await import('../tools/adaption-proxy.mjs');
  const first = JSON.parse(adaptionRequest({ action: 'hints', problem }, { key: 'k', model: 'glm-5.2' }).init.body);
  const retry = adaptionRequest({ action: 'hints', problem, lowEffort: true }, { key: 'k', model: 'glm-5.2' });
  const body = JSON.parse(retry.init.body);
  assert.equal(first.model, 'glm-5.2');
  assert.equal(body.model, RETRY_MODEL);
  assert.equal(retry.url, ENDPOINT);                       // Adaption only
  assert.match(body.messages[0].content, /keep your reasoning short/);
  assert.equal(JSON.parse(adaptionRequest({ action: 'hints', problem, lowEffort: true }, { key: 'k', model: 'glm-5.2', retryModel: '' }).init.body).model, 'glm-5.2');
});
