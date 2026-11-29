// content.js loaded twice into one tab (extension reloaded while LeetCode is open) — run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('a second copy of content.js loads cleanly, and the old copy goes quiet', () => {
  const src = readFileSync(new URL('../content/content.js', import.meta.url), 'utf8');
  const shared = readFileSync(new URL('../shared/problem-data.js', import.meta.url), 'utf8');
  const listeners = [], intervals = [];
  let runtimeId = 'ext-1';
  const el = () => ({ textContent: '', getAttribute: () => '', querySelectorAll: () => [] });
  const ctx = {
    console: { log() {}, warn() {} }, setTimeout: () => 0, clearTimeout() {},
    setInterval: fn => { intervals.push({ fn, on: true }); return intervals.length; },
    clearInterval: id => { intervals[id - 1].on = false; },
    MutationObserver: class { observe() {} disconnect() { this.off = true; } },
    window: { location: { pathname: '/problems/two-sum/' }, addEventListener() {}, removeEventListener() {} },
    document: { querySelector: () => null, querySelectorAll: () => [], body: {}, head: {}, cookie: '', addEventListener() {}, title: 'Two Sum' },
    chrome: { runtime: { get id() { return runtimeId; }, sendMessage: async () => {}, onMessage: { addListener: fn => listeners.push(fn) } } },
    fetch: async () => ({ ok: false }), DOMParser: class { parseFromString() { return { body: { textContent: '' } }; } }
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(shared, ctx);
  vm.runInContext(src, ctx);                       // the first copy
  runtimeId = 'ext-1';                              // extension reloaded: same id, new copy injected
  assert.doesNotThrow(() => vm.runInContext(src, ctx));   // no "graphqlCache has already been declared"
  assert.equal(listeners.length, 2);
  // the OLD copy no longer answers messages; the new one does
  assert.equal(listeners[0]({ type: 'GET_PROBLEM_DATA' }, {}, () => {}), false);
  assert.equal(listeners[1]({ type: 'NOTHING' }, {}, () => {}), true);
  // the old copy's 300 ms navigation poll stops itself on its next tick
  intervals[0].fn();
  assert.equal(intervals[0].on, false);
  assert.equal(intervals[1].on, true);
});
