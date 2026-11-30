// Companies tab: "what does Amazon ask?" — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadCompanyLists, companyOptions, companyProblems, filterProblems, solvedSlugs, progress, pickNext, companyLabel, buildCompanyCsv } from '../api/company-lists.js';

const DOC = {
  source: 'test', builtAt: '2026-11-10',
  companies: {
    Zeta: [['z-one', 'Z One', 3, 'E', 0]],
    Amazon: [['lru-cache', 'LRU Cache', 117, 'M', 0], ['two-sum', 'Two Sum', 117, 'E', 0],
             ['trapping-rain-water', 'Trapping Rain Water', 45, 'H', 0], ['meeting-rooms-ii', 'Meeting Rooms II', 48, 'M', 1]],
    Facebook: [['valid-palindrome-ii', 'Valid Palindrome II', 30, 'E', 0]],
    Empty: []
  }
};

test('companies: popular ones first, then A→Z; empty lists left out; display names', () => {
  const opts = companyOptions(DOC);
  assert.deepEqual(opts.map(o => o.name), ['Amazon', 'Facebook', 'Zeta']);
  assert.equal(opts[0].count, 4);
  assert.equal(opts[1].label, 'Meta (Facebook)');
  assert.equal(companyLabel('tiktok'), 'TikTok');
  assert.deepEqual(companyOptions(null), []);
});

test('a company list keeps the file order (most asked first) with its full-list rank', () => {
  const list = companyProblems(DOC, 'Amazon');
  assert.deepEqual(list.map(p => p.slug), ['lru-cache', 'two-sum', 'trapping-rain-water', 'meeting-rooms-ii']);
  assert.deepEqual(list[0], { rank: 1, slug: 'lru-cache', title: 'LRU Cache', times: 117, difficulty: 'Medium', premium: false, freq: null, recency: 4 });
  assert.equal(list[3].premium, true);
  assert.deepEqual(companyProblems(DOC, 'Nobody'), []);
});

test('filters: difficulty, hide solved, hide Premium — ranks are not renumbered', () => {
  const list = companyProblems(DOC, 'Amazon');
  const solved = new Set(['two-sum']);
  assert.deepEqual(filterProblems(list, { difficulty: 'Medium' }).map(p => p.rank), [1, 4]);
  assert.deepEqual(filterProblems(list, { hideSolved: true, solved }).map(p => p.slug), ['lru-cache', 'trapping-rain-water', 'meeting-rooms-ii']);
  assert.deepEqual(filterProblems(list, { hidePremium: true, difficulty: 'Medium' }).map(p => p.slug), ['lru-cache']);
});

test('solved slugs come from stats; old entries without the flag count as solved', () => {
  const s = solvedSlugs({ problems: { 'two-sum': { solved: true }, 'lru-cache': { solved: false }, 'old-one': { score: 80 } } });
  assert.deepEqual([...s].sort(), ['old-one', 'two-sum']);
  assert.equal(solvedSlugs(undefined).size, 0);
});

test('progress and the practise button: unsolved free problems from the top N only', () => {
  const list = companyProblems(DOC, 'Amazon');
  const solved = new Set(['lru-cache', 'two-sum']);
  assert.deepEqual(progress(list, solved, 2), { solved: 2, total: 2 });
  assert.deepEqual(progress(list, solved), { solved: 2, total: 4 });
  assert.equal(pickNext(list, solved, { top: 4, random: () => 0.99 }).slug, 'trapping-rain-water');   // Premium one skipped
  assert.equal(pickNext(list, solved, { top: 2 }), null);
});

test('loading: a bad or missing file gives null, never an error', async () => {
  assert.equal(await loadCompanyLists({ url: 'x', fetchFn: async () => new Response('nope', { status: 404 }) }), null);
  assert.equal(await loadCompanyLists({ url: 'x', fetchFn: async () => new Response('[1,2]') }), null);
  assert.equal(await loadCompanyLists({ url: 'x', fetchFn: async () => { throw new Error('offline'); } }), null);
  const doc = await loadCompanyLists({ url: 'x', fetchFn: async () => Response.json(DOC) });
  assert.equal(companyProblems(doc, 'Amazon').length, 4);
});

test('the bundled data file (liquidslr only): big companies, sorted by frequency, valid rows', () => {
  const doc = JSON.parse(readFileSync(new URL('../data/company-problems.json', import.meta.url), 'utf8'));
  assert.ok(Array.isArray(doc.problems) && doc.problems.length > 3000);
  assert.ok(Object.keys(doc.companies).length > 200);
  for (const c of ['Amazon', 'Google', 'Meta', 'Microsoft']) {
    const list = companyProblems(doc, c);
    assert.ok(list.length > 1000, `${c} has ${list.length}`);
    const fresh = list.filter(p => p.freq != null);
    for (let i = 1; i < fresh.length; i++) assert.ok(fresh[i - 1].freq >= fresh[i].freq, `${c} sorted at ${i}`);
    assert.ok(list.every(p => /^[a-z0-9-]+$/.test(p.slug) && p.title && p.recency >= 0 && p.recency <= 4));
    assert.ok(list.some(p => p.recency === 0), `${c} has problems from the last 30 days`);
  }
  assert.equal(companyProblems(doc, 'Amazon')[0].slug, 'two-sum');
  // only the new lists: no 2022 rows, every row has a frequency
  assert.ok(Object.values(doc.companies).flat().every(r => typeof r[1] === 'number' && r[2] <= 3));
  assert.doesNotMatch(doc.source, /2022/);
  assert.ok(doc.problems.filter(p => p[2]).length / doc.problems.length > 0.98, 'difficulty known for nearly every problem');
});

test('new format: frequency, recency and the period filter', () => {
  const doc = { problems: [['a', 'A', 'E', 0], ['b', 'B', 'M', 1], ['c', 'C', 'H', 0], ['d', 'D', 'E', 0]],
                companies: { X: [[0, 90.5, 0, 12], [1, 60, 2, 0], [2, 40, 3, 0], [3, null, 4, 7]] } };
  const list = companyProblems(doc, 'X');
  assert.deepEqual(list[0], { rank: 1, slug: 'a', title: 'A', difficulty: 'Easy', premium: false, freq: 90.5, recency: 0, times: 12 });
  assert.equal(list[3].freq, null);
  assert.equal(list[1].premium, true);
  assert.deepEqual(filterProblems(list, { period: '30d' }).map(p => p.slug), ['a']);
  assert.deepEqual(filterProblems(list, { period: '6m' }).map(p => p.slug), ['a', 'b']);
  assert.deepEqual(filterProblems(list, {}).map(p => p.slug), ['a', 'b', 'c', 'd']);
  assert.deepEqual(filterProblems(list, { period: '3m', difficulty: 'Easy' }).map(p => p.slug), ['a']);
});

test('"Asked by" tags: new names, at most 4 per problem', () => {
  const tags = JSON.parse(readFileSync(new URL('../data/companies.json', import.meta.url), 'utf8'));
  assert.ok(Object.keys(tags).length > 3000);
  assert.ok(Object.values(tags).every(t => Array.isArray(t) && t.length >= 1 && t.length <= 4));
  assert.ok(!Object.values(tags).flat().includes('Facebook'), 'Facebook is called Meta now');
  assert.ok(tags['two-sum'].includes('Google') || tags['two-sum'].includes('Amazon'));
});

test('problems solved on LeetCode itself (not only with LeetHint) get the ✓', () => {
  const content = readFileSync(new URL('../content/content.js', import.meta.url), 'utf8');
  assert.match(content, /message\.type === 'GET_SOLVED_ON_LEETCODE'/);
  assert.match(content, /filters: \{ status: 'AC' \}/);
  const tab = readFileSync(new URL('../sidepanel/companies.js', import.meta.url), 'utf8');
  assert.match(tab, /type: 'GET_SOLVED_ON_LEETCODE'/);
  // LeetCode's Accepted list decides the ✓; LeetHint's own detected solves only until it's been read
  assert.match(tab, /solved = onLeetCode \? new Set\(onLeetCode\) : detectedSolves\(mine\)/);
  assert.match(tab, /p\?\.solved === true/);
  // signed out → no list (never a guess); an Accepted is added at once, even with the panel closed
  assert.match(content, /if \(!status\?\.isSignedIn\) return null;/);
  assert.match(content, /markSolvedOnLeetCode\(armedSlug\)/);
  assert.doesNotMatch(readFileSync(new URL('../sidepanel/sidepanel.html', import.meta.url), 'utf8'), /id="btn-solved"/);
});

test('Companies tab: no "showing X of Y"; filters reset when the problem changes', () => {
  const tab = readFileSync(new URL('../sidepanel/companies.js', import.meta.url), 'utf8');
  assert.doesNotMatch(tab, /showing \$\{rows\.length/);
  assert.match(tab, /export function resetCompanyFilters\(slug\)/);
  assert.match(tab, /difficulty: '', period: '', hideSolved: false, hidePremium: false/);
  const panel = readFileSync(new URL('../sidepanel/sidepanel.js', import.meta.url), 'utf8');
  assert.match(panel, /resetCompanyFilters\(slug\)/);
});

test('company CSV: every row, solved via LeetHint (score, date) or LeetCode, safe cells', () => {
  const rows = [
    { rank: 1, slug: 'two-sum', title: 'Two Sum', difficulty: 'Easy', freq: 99.6, recency: 0, premium: false },
    { rank: 2, slug: 'lru-cache', title: 'LRU Cache, "design"', difficulty: 'Medium', freq: 80, recency: 2, premium: false },
    { rank: 3, slug: 'meeting-rooms-ii', title: '=Meeting Rooms II', difficulty: 'Medium', freq: 50, recency: 3, premium: true },
    { rank: 4, slug: 'not-done', title: 'Not Done', difficulty: 'Hard', freq: 10, recency: 1, premium: false }
  ];
  const csv = buildCompanyCsv(rows, {
    solved: new Set(['two-sum', 'lru-cache']),
    mine: { 'two-sum': { solved: true, score: 80, solvedOn: '2026-11-20' }, 'not-done': { solved: true, score: 40 } },
    onLeetCode: new Set(['lru-cache'])
  });
  const lines = csv.replace(/^\uFEFF/, '').trim().split('\r\n');
  assert.equal(lines.length, 5);
  assert.match(lines[0], /^Rank,Problem,Difficulty/);
  assert.equal(lines[1], '1,Two Sum,Easy,100,last 30 days,No,Yes,LeetHint,80,2026-11-20,https://leetcode.com/problems/two-sum/');
  assert.equal(lines[2], '2,"LRU Cache, ""design""",Medium,80,last 6 months,No,Yes,LeetCode,,,https://leetcode.com/problems/lru-cache/');
  assert.match(lines[3], /^3,"'=Meeting Rooms II",Medium,50,older,Yes,No,,,,/);
  assert.match(lines[4], /^4,Not Done,Hard,10,last 3 months,No,No,,,,/);
});
