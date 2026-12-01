// Feature 3: Hint 5 = brute force → optimal — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseBrute, needsBrute, buildBrutePrompt, MAX_TRIES } from '../tools/brute-force.mjs';
import { mapStaticFile, leadingBigO } from '../api/ai.js';

const reply = '---BRUTE---\n```cpp\nclass Solution { };\n```\n---TC---\nO(n^2)\n---SC---\nO(1)\n---SLOW---\nChecks every pair.\n---IDEA---\nRemember seen values in a hash map.\n---END---';

test('the brute-force reply is read into code, complexity and the two explanation lines', () => {
  assert.deepEqual(parseBrute(reply), { code: 'class Solution { };', tc: 'O(n^2)', sc: 'O(1)', slow: 'Checks every pair.', idea: 'Remember seen values in a hash map.' });
  assert.equal(parseBrute('no format'), null);
  assert.match(buildBrutePrompt({ title: 'Two Sum', description: 'x' }, { code: { cpp: 'opt' }, tc: 'O(n)' }), /genuinely SLOWER/);
});

test('only verified problems get one, and only once', () => {
  const ok = { code: { cpp: 'x' }, verified: { strict: { ok: true } } };
  assert.equal(needsBrute(ok, {}), true);
  assert.equal(needsBrute({ ...ok, brute: { verified: {} } }, {}), false);
  assert.equal(needsBrute(ok, { done: 'same-complexity' }), false);
  assert.equal(needsBrute(ok, { tries: MAX_TRIES }), false);
  assert.equal(needsBrute({ code: { cpp: 'x' }, verified: {} }, {}), false);
});

test('the panel only shows a brute force that passed the examples, behind a toggle, with the TLE note', () => {
  const file = { hints: ['a', 'b', 'c', 'd'], code: { cpp: 'opt' }, brute: { code: 'b', tc: 'O(n^2)', slow: 's', idea: 'i', verified: { examples: '3/3' } } };
  assert.equal(mapStaticFile(file).brute.code, 'b');
  assert.equal(mapStaticFile({ ...file, brute: { code: 'b' } }).brute, null);   // not verified → not shown
  const panel = readFileSync(new URL('../sidepanel/sidepanel.js', import.meta.url), 'utf8');
  assert.match(panel, /data-mode="brute">Brute force<\/button><button data-mode="optimal">Optimal/);
  assert.match(panel, /may get <b>Time Limit Exceeded<\/b>/);
  assert.match(panel, /<details class="brute-bridge">/);   // closed by default
  assert.match(panel, /fixBtn\.hidden = isBrute\(\)/);
});

test('an empty AI reply is asked again in brief mode, and never counts as a try', () => {
  const src = readFileSync(new URL('../tools/brute-force.mjs', import.meta.url), 'utf8');
  assert.match(src, /for \(const lowEffort of \[false, true\]\)/);
  assert.match(src, /empty reply twice'\), \{ transient: true \}/);
});

test('the brute force complexity shows only the O(...) part', () => {
  assert.equal(leadingBigO('O(n * m), where n is the number of buildings and m is the number of restrictions.'), 'O(n * m)');
  assert.equal(leadingBigO('O(2^k · k) time (every pop/push sequence is enumerated)'), 'O(2^k · k)');
  assert.equal(leadingBigO('O(n log(n))'), 'O(n log(n))');
  assert.equal(leadingBigO(''), '');
});
