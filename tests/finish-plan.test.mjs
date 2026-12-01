// Feature 5: finish the last hard problems — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { finishPlan, noteFor, nothingLeft, LIMITS, ROTATION, modelFor } from '../tools/finish-plan.mjs';

const difficulty = { 'easy-a': 'Easy', 'med-b': 'Medium', 'hard-c': 'Hard', 'done-d': 'Medium', 'bad-e': 'Hard' };
const files = new Set(['done-d', 'bad-e']);
const hasFile = s => files.has(s);

test('missing Easy/Medium → Groq, missing Hard → another model, strict failures → regenerate', () => {
  const plan = finishPlan({ difficulty, hasFile, strict: { 'bad-e': { ok: false, why: 'not optimal (x): O(n)' }, 'done-d': { ok: false, retry: true } } });
  assert.deepEqual(plan.groq, ['easy-a', 'med-b']);
  assert.deepEqual(plan.hard.map(x => x.slug), ['hard-c']);
  assert.deepEqual(plan.regen.map(r => r.slug), ['bad-e']);   // a "check again later" isn't regenerated
  assert.match(plan.regen[0].note, /NOT optimal/);
  assert.equal(nothingLeft(plan), false);
});

test('tries are limited: a problem no model solves stops costing credits and stays off', () => {
  const plan = finishPlan({
    difficulty, hasFile,
    groqState: { failed: { 'easy-a': { attempts: LIMITS.groqTries } } },
    finish: { tried: { 'hard-c': [...ROTATION], 'bad-e': [...ROTATION], 'easy-a': [...ROTATION] } },
    strict: { 'bad-e': { ok: false, why: 'Mismatch' } }
  });
  assert.deepEqual(plan.groq, ['med-b']);
  assert.deepEqual(plan.hard, []);   // every model tried
  assert.deepEqual(plan.regen, []);
  assert.deepEqual(plan.givenUp, ['bad-e', 'easy-a', 'hard-c']);
});

test('the regeneration note says what was wrong', () => {
  assert.match(noteFor({ why: 'max case', tle: true }), /TOO SLOW/);
  assert.match(noteFor({ why: 'Mismatch: cand=1 ref=2' }), /WRONG ANSWER/);
});

test('runs only when Groq has quota, from the 2-hour job', () => {
  const job = readFileSync(new URL('../tools/finish-remaining.mjs', import.meta.url), 'utf8');
  assert.match(job, /if \(!groq\.ok\) \{ log\(`Groq not available/);
  assert.match(job, /'--model', model\]/);                     // the model rotation
  assert.match(job, /GENERATED_BY: `adaption:\$\{model\}`/);   // recorded, so it never judges itself
  assert.doesNotMatch(job, /console\.log\(key|log\([^)]*key\b/);   // the key is never printed
  const nightly = readFileSync(new URL('../tools/prefill-nightly.sh', import.meta.url), 'utf8');
  assert.match(nightly, /node tools\/finish-remaining\.mjs/);
});

test('a problem Groq keeps failing on moves to the other model', () => {
  const plan = finishPlan({ difficulty, hasFile, finish: { groqRuns: { 'easy-a': LIMITS.groqRuns } } });
  assert.deepEqual(plan.groq, ['med-b']);
  assert.deepEqual(plan.hard.map(x => x.slug), ['easy-a', 'hard-c']);
});

test('each new try uses a model that has not tried the problem yet', () => {
  assert.equal(new Set(ROTATION).size, ROTATION.length);
  assert.ok(!ROTATION.includes('glm-5.2'));   // the pre-fill's own model already failed these
  const plan = finishPlan({ difficulty, hasFile, finish: { tried: { 'hard-c': [ROTATION[0]], 'bad-e': [ROTATION[0], ROTATION[1]] } }, strict: { 'bad-e': { ok: false, why: 'Mismatch' } } });
  assert.deepEqual(plan.hard.find(x => x.slug === 'hard-c'), { slug: 'hard-c', model: ROTATION[1] });
  assert.equal(plan.regen[0].model, ROTATION[2]);
  const done = finishPlan({ difficulty, hasFile, finish: { tried: { 'hard-c': [...ROTATION] } } });
  assert.ok(done.givenUp.includes('hard-c'));   // every model tried → stays off the site
});
