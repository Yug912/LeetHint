// tools/prefill-review.mjs — the pre-fill's optimality check (pure: no network).
//
export const REVIEW_VERSION = 2;   // bump when the review's rules change: files reviewed earlier are redone

// After a solution compiles and passes LeetCode's examples, a second AI call
// reviews it: the EXACT time/space complexity of this code (substring copies,
// hashing, recursion stack…) and whether an asymptotically better approach is
// known. Not optimal → the problem is regenerated with that approach and checked
// again; still not optimal → no static file. A wrong TC/SC is corrected.
// Tested in tests/prefill-review.test.mjs.

export function buildReviewPrompt(problem, sol) {
  return `You are a strict reviewer of LeetCode solutions. Analyse the C++ solution below.

Problem ${problem.problemNumber}. ${problem.title} (${problem.difficulty})
${problem.description}

Solution:
\`\`\`cpp
${sol.code}
\`\`\`

Claimed time complexity: ${sol.tc}
Claimed space complexity: ${sol.sc}

Use the conventions of LeetCode's official editorials and of coding interviews:
- Hash table (unordered_map / unordered_set) insert and lookup are O(1) on average. Never call a hash-based
  solution slower because of hash collisions.
- Express complexity in the input's size variables (n, m, k, L, the value of n…). A loop whose length depends
  on the input — even one bounded by the constraints (n ≤ 45, values < 2^31 → about 31 bit steps) — is NOT
  O(1): write O(n), O(log n), O(log V) etc. Only sizes that never depend on the input are constants: a fixed
  alphabet (26 letters, 128 ASCII), a fixed 9×9 board, a fixed 32-bit word when the problem is about the bits
  of one fixed-width integer.

1. Work out the time and space complexity of THIS code as written. Count the real cost of every operation:
   building or hashing a substring of length L is O(L); copying a vector is O(size); recursion uses stack
   space; std::sort is O(n log n) time and O(log n) stack space. Do not count the input, and do not count the
   output the problem asks you to return. Say what a letter means if the statement does not define it.
2. Decide whether the approach is OPTIMAL, the way the editorial would: is there a known approach with a
   better time complexity (by the conventions above)? If the time is already the best known, is there one
   with the same time and less extra space? Only then it is NOT optimal: name that approach and its
   complexity. Trading more time for less space is never "better". Ignore constant factors.
   Only EXACT algorithms count: a floating-point closed form (Binet's formula, sqrt/pow tricks) is not a
   better approach, because it loses precision. A probabilistic method (a rolling hash compared without
   checking the actual characters, randomisation that can fail) is not better than an exact one either.
   The better approach must be one LeetCode's editorial or a strong interview answer would use for this
   problem — not a research-level structure (suffix automaton, suffix tree, Fibonacci heap, in-place tree
   rebuilds like DSW) that no editorial for this problem uses.

3. Say whether the CLAIMED complexities above are correct for this code. Different notation for the same
   complexity (O(n·m) vs O(m·n), a different letter for the same quantity) counts as correct.

Keep your reasoning concise — the reply has a length limit and the JSON must fit.
Reply with ONLY this JSON, nothing else. "tc" and "sc" contain ONLY the big-O expression — no words:
{"tc": "O(...)", "sc": "O(...)", "claimCorrect": true, "optimal": true, "better": "", "reason": "one short sentence"}
(when not optimal: "optimal": false and "better": "<approach> — <time> time, <space> space")`;
}

// The model's reply → { tc, sc, optimal, better, reason } or null when it isn't that JSON
export function parseReview(text) {
  const t = String(text || '').replace(/```(?:json)?/g, '');
  const start = t.lastIndexOf('{"tc"') >= 0 ? t.lastIndexOf('{"tc"') : t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let r;
  try { r = JSON.parse(t.slice(start, end + 1)); } catch { return null; }
  if (typeof r.tc !== 'string' || typeof r.sc !== 'string' || typeof r.optimal !== 'boolean') return null;
  const tc = bigO(r.tc), sc = bigO(r.sc);
  if (!tc || !sc) return null;
  return { tc, sc, claimCorrect: r.claimCorrect !== false, optimal: r.optimal, better: String(r.better || '').trim(), reason: String(r.reason || '').trim() };
}

// "O(n * amount) where n = …" → "O(n * amount)": just the big-O, up to its closing bracket
export function bigO(s) {
  const t = String(s || '').trim();
  if (!t.startsWith('O(')) return '';
  let depth = 0;
  for (let i = 1; i < t.length; i++) {
    if (t[i] === '(') depth++;
    else if (t[i] === ')' && --depth === 0) return t.slice(0, i + 1);
  }
  return '';
}

// "O(n · L²)" and "O(n*L^2)" are the same complexity
export function sameComplexity(a, b) {
  const norm = s => String(s || '').toLowerCase()
    .replace(/²/g, '^2').replace(/³/g, '^3')
    .replace(/[·×*⋅]/g, '').replace(/\s+/g, '').replace(/\\/g, '');
  return norm(a) === norm(b);
}

// The note added to the prompt when the first solution was not optimal
export function optimalNote(review) {
  return `IMPORTANT — a reviewer found that the usual solution is not optimal: ${review.reason} ` +
         `Use the optimal approach: ${review.better}. Your hints, approach, code, time and space complexity ` +
         `must ALL be about that optimal approach.`;
}
