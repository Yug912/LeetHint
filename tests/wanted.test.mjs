// Problems opened without a verified hint → pre-filled first — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeD1 } from './helpers/fake-d1.mjs';
import { wantedToDo, MAX_TRIES } from '../tools/wanted.mjs';

globalThis.fetch = async () => new Response('{}', { status: 404 });
const { default: worker } = await import('../backend/src/index.js?wanted');
const ask = (env, slug) => worker.fetch(new Request('https://api.test/v1/wanted', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'chrome-extension://test' }, body: JSON.stringify({ slug })
}), env, { waitUntil() {} });

test('the server counts each problem asked for; a bad name is refused', async () => {
  const DB = fakeD1();
  assert.equal((await ask({ DB }, 'two-sum')).status, 204);
  assert.equal((await ask({ DB }, 'two-sum')).status, 204);
  assert.equal((await ask({ DB }, 'jump-game')).status, 204);
  assert.equal((await ask({ DB }, '../etc')).status, 400);
  const rows = DB.db.prepare('SELECT slug, count FROM wanted ORDER BY slug').all().map(r => ({ ...r }));
  assert.deepEqual(rows, [{ slug: 'jump-game', count: 1 }, { slug: 'two-sum', count: 2 }]);
});

test('pre-fill order: free, not verified yet, tries left, most asked first', () => {
  const wanted = { a: { count: 1, last: 5 }, b: { count: 9, last: 1 }, premium: { count: 50 }, done: { count: 7 }, tired: { count: 8 } };
  const todo = wantedToDo(wanted, { free: new Set(['a', 'b', 'done', 'tired']), verified: s => s === 'done', tries: { tired: MAX_TRIES } });
  assert.deepEqual(todo, ['b', 'a']);
});

test('the panel asks for a verified version when it falls back to live AI, and the Mac does those first', () => {
  const panel = readFileSync(new URL('../sidepanel/sidepanel.js', import.meta.url), 'utf8');
  assert.match(panel, /requestVerified\(problem\.slug\);[^\n]*\n\s*if \(LIVE_FALLBACK\) return false;/);
  const nightly = readFileSync(new URL('../tools/prefill-nightly.sh', import.meta.url), 'utf8');
  assert.ok(nightly.indexOf('node tools/wanted.mjs') < nightly.indexOf('node tools/prefill.mjs "${ARGS[@]}"'));
  const action = readFileSync(new URL('../.github/workflows/sync-cache.yml', import.meta.url), 'utf8');
  assert.match(action, /node tools\/export-wanted\.mjs/);
});
