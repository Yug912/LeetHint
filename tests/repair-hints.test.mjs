// tools/repair-hints.mjs — the prompt and the reply parsing (no AI here)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repairPrompt, parseRepair } from '../tools/repair-hints.mjs';

const f = { hints: ['h1 is a question about the structure?', 'h2 names the technique on an example', 'h3 pseudocode of the whole thing', 'h4 **Pitfall** - x'],
            approach: 'two pointers', tc: 'O(n)', sc: 'O(1)', code: { cpp: 'class Solution {};' } };

test('the repair prompt carries the issues, the current hints, the verified code and the rules', () => {
  const p = repairPrompt({ title: 'T', difficulty: 'Easy', description: 'D' }, f, ['Hint 3 reads prefMax[-1]'], 'judges: still wrong');
  assert.match(p, /Hint 3 reads prefMax\[-1\]/);
  assert.match(p, /previous fix was rejected: judges: still wrong/);
  assert.match(p, /WORD FOR WORD/);
  assert.match(p, /class Solution \{\};/);
});

test('a reply parses only with exactly 4 real hints', () => {
  const ok = parseRepair('```json\n{"hints": ["' + 'a'.repeat(30) + '", "' + 'b'.repeat(30) + '", "' + 'c'.repeat(30) + '", "' + 'd'.repeat(30) + '"], "approach": "x"}\n```');
  assert.equal(ok.hints.length, 4);
  assert.equal(ok.approach, 'x');
  assert.equal(parseRepair('{"hints": ["only one hint here, long enough"]}'), null);
  assert.equal(parseRepair('{"hints": ["' + 'a'.repeat(30) + '", "", "' + 'c'.repeat(30) + '", "' + 'd'.repeat(30) + '"]}'), null);
  assert.equal(parseRepair('not json'), null);
});
