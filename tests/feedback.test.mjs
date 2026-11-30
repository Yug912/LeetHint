// Feedback (Stats tab) and the owner emails — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from './helpers/fake-d1.mjs';
import { reviewEmail } from '../tools/email-reviews.mjs';
import { DEFAULT_TO } from '../backend/src/mail.js';

const mails = [];
globalThis.fetch = async (url, init) => {
  if (String(url).includes('api.resend.com')) { mails.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); }
  return new Response('{}', { status: 404 });
};
const { default: worker } = await import('../backend/src/index.js?feedback');

async function feedback(env, body, install = '11111111-1111-4111-8111-111111111111') {
  const pending = [];
  const res = await worker.fetch(new Request('https://api.test/v1/feedback', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'chrome-extension://test', 'X-LeetHint-Install': install },
    body: JSON.stringify(body)
  }), env, { waitUntil: p => pending.push(p) });
  await Promise.all(pending);
  return res;
}

test('feedback is stored and emailed to leethint@gmail.com, with the reply address', async () => {
  mails.length = 0;
  const DB = fakeD1();
  const res = await feedback({ DB, RESEND_API_KEY: 'k' }, { kind: 'bug', message: 'Hint 3 of two-sum is confusing', contact: 'me@example.com', version: '1.2.0' });
  assert.equal(res.status, 204);
  const row = DB.db.prepare('SELECT kind, message, contact, version FROM feedback').get();
  assert.deepEqual({ ...row }, { kind: 'bug', message: 'Hint 3 of two-sum is confusing', contact: 'me@example.com', version: '1.2.0' });
  assert.equal(mails.length, 1);
  assert.deepEqual(mails[0].to, [DEFAULT_TO]);
  assert.equal(DEFAULT_TO, 'leethint@gmail.com');
  assert.equal(mails[0].reply_to, 'me@example.com');
  assert.match(mails[0].subject, /^LeetHint bug: Hint 3/);
});

test('no key: still stored, nothing sent; empty or flooding feedback is refused', async () => {
  mails.length = 0;
  const DB = fakeD1();
  assert.equal((await feedback({ DB }, { kind: 'idea', message: 'dark mode toggle', contact: 'not-an-email' })).status, 204);
  assert.equal(mails.length, 0);
  assert.equal(DB.db.prepare('SELECT contact FROM feedback').get().contact, '');   // a bad address is dropped
  assert.equal((await feedback({ DB }, { kind: 'idea', message: ' ' })).status, 400);
  await feedback({ DB }, { message: 'two' });
  await feedback({ DB }, { message: 'three' });
  assert.equal((await feedback({ DB }, { message: 'four' })).status, 429);   // 3 a day per install
  assert.equal((await feedback({ DB }, { message: 'other install' }, '22222222-2222-4222-8222-222222222222')).status, 204);
});

test('report reviews: one email listing what to review and what was taken down; sent once', () => {
  const reviews = {
    'two-sum': { verdict: 'passed the strict check: the hint looks correct, owner to review', reports: [{ reason: 'wrong_solution', note: 'Input: [3,3] Expected: [0,1]' }], emailed: false },
    'jump-game': { verdict: 'confirmed wrong: taken down', why: 'Mismatch', reports: [], emailed: false },
    'old-one': { verdict: 'passed …', emailed: true }
  };
  const mail = reviewEmail(reviews);
  assert.match(mail.subject, /1 reported hint\(s\) to review/);
  assert.match(mail.text, /PLEASE REVIEW[\s\S]*two-sum[\s\S]*Expected: \[0,1\]/);
  assert.match(mail.text, /CONFIRMED and taken down[\s\S]*jump-game/);
  assert.deepEqual(mail.slugs, ['two-sum', 'jump-game']);
  assert.equal(reviewEmail({ 'old-one': reviews['old-one'] }), null);
});
