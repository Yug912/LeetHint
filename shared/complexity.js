// shared/complexity.js — "Will this time out?" A HEURISTIC, shown as one.
//
// From the statement: the largest input-size bound (n <= 10^5,
// 1 <= nums.length <= 2 * 10^4). From the editor code: the deepest nesting of
// for / while loops, sort() as n log n, and a function that calls itself
// twice (without a memo) as possibly exponential. With a budget of ~10^8
// simple operations, too much work → a gentle warning and a target.
// Pure functions — no DOM, no chrome.*.

const BUDGET = 1e8;

// "2 * 10^4" | "10^5" | "1e5" | "10⁵" | "100000" | "5 x 10^4" → number
export function parseBound(expr) {
  const s = String(expr || '').replace(/[,_\s]/g, '').replace(/⁰|¹|²|³|⁴|⁵|⁶|⁷|⁸|⁹/g, d => '^' + '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(d))
    .replace(/\^\^/g, '^').replace(/(\^\d)\^(\d)/g, '$1$2');
  const m = s.match(/^(?:(\d+(?:\.\d+)?)[*x×·])?(\d+(?:\.\d+)?)(?:\^(\d+)|e(\d+))?$/i);
  if (!m) return NaN;
  const coef = m[1] ? Number(m[1]) : 1;
  const base = Number(m[2]);
  const exp = m[3] ?? m[4];
  return coef * (exp !== undefined ? (m[4] !== undefined ? base * 10 ** Number(exp) : base ** Number(exp)) : base);
}

// A constraint about SIZE (how many items), not about values. Ranked, because a
// bare n or k is often a VALUE (1 <= k <= 10^9, 0 <= n <= 10^9 in math problems):
//   2  a length / count: nums.length, s.size(), "number of nodes", or a letter
//      declared as one (n == nums.length)
//   1  a bare n or m (usually the size when nothing else is given)
//   0  any other size-like word (k, queries, ...): only when nothing better exists
const STRONG = /\.length|\.size\(?\)?|\blen\(|number of|\bnodes\b|\bedges\b|\brows\b|\bcols\b|\bcolumns\b/i;
const SIZE_HINT = /\.length|\.size\(?\)?|\blen\(|\bn\b|\bm\b|\bk\b|number of|count|size|nodes|edges|rows|cols|columns|queries|words|points|intervals/i;

// → { bound, text } for the input size, or null
export function maxConstraint(statement) {
  const text = String(statement || '');
  // letters that name a length: "n == nums.length", "m == grid.length"
  const lengthVars = new Set([...text.matchAll(/\b([a-zA-Z])\s*==\s*[\w.\[\]]+\.(?:length|size\(\))/g)].map(m => m[1]));
  let best = null;
  const consider = (left, expr, rankHint) => {
    const bound = parseBound(expr);
    if (!Number.isFinite(bound) || bound < 2) return;
    const letters = [...left.matchAll(/\b([a-zA-Z])\b/g)].map(m => m[1]);
    const rank = rankHint ?? (STRONG.test(left) || letters.some(v => lengthVars.has(v)) ? 2 : /\b[nm]\b/.test(left) ? 1 : 0);
    if (!best || rank > best.rank || (rank === best.rank && bound > best.bound)) best = { bound, text: expr.trim().replace(/\s+/g, ' '), rank };
  };
  // constraint lines are short: runs of spaces collapsed and very long lines cut, so the regex below
  // never goes quadratic on odd text (a 16,000-space line took 8 s before)
  for (const line of text.split(/\n|;/).map(l => l.replace(/\s+/g, ' ').slice(0, 400))) {
    for (const m of line.matchAll(/([^<≤=\n]{0,60}?)\s*(?:<=|≤|<)\s*([\d.\s*x×·^⁰¹²³⁴⁵⁶⁷⁸⁹e]+?)(?=\s*(?:$|,|\.\s|\)|[a-z]))/gi)) {
      const left = m[1];
      if (!SIZE_HINT.test(left) || /\[[^\]]*\]\s*$/.test(left.trim()) && !/\.length|size/i.test(left)) continue;
      consider(left, m[2]);
    }
    // "The number of nodes in the tree is in the range [0, 10^4]."
    const r = /(number of|nodes|edges|length|size)[^[\n]{0,60}\[\s*[-\d.^*x×·\s]+,\s*([\d.\s*x×·^⁰¹²³⁴⁵⁶⁷⁸⁹e]+?)\s*\]/i.exec(line);
    if (r) consider(r[1], r[2], 2);
  }
  return best && { bound: best.bound, text: best.text };
}

// Comments and string literals out, so "for" inside them doesn't count
function stripNoise(code, lang) {
  let c = String(code || '');
  if (lang === 'python3' || lang === 'python') {
    c = c.replace(/("""|''')[\s\S]*?\1/g, '""').replace(/#.*$/gm, '');
  } else {
    c = c.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, '');
  }
  return c.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g, '""');
}

// Deepest loop nesting — brace languages (C++, Java, JavaScript, ...)
function braceLoopDepth(code) {
  const loopRe = /\b(for|while)\s*\(|\.forEach\s*\(|\bdo\s*\{/y;
  const stack = [];   // 'loop' | 'block' for each open {, plus pending single-statement loops
  let pendingLoops = 0, singleLoops = [], max = 0;
  const depth = () => stack.filter(x => x === 'loop').length + singleLoops.length;
  for (let i = 0; i < code.length; i++) {
    loopRe.lastIndex = i;
    const m = loopRe.exec(code);
    if (m && (i === 0 || /\W/.test(code[i - 1]) || code[i] === '.')) {
      if (m[0].startsWith('do')) { stack.push('loop'); max = Math.max(max, depth()); i += m[0].length - 1; continue; }
      // skip the (...) header
      let j = i + m[0].length, p = 1;
      for (; j < code.length && p > 0; j++) { if (code[j] === '(') p++; else if (code[j] === ')') p--; }
      if (m[0].startsWith('.forEach')) {          // arr.forEach(x => { ... }) — the body is inside the parens
        stack.push('loop'); max = Math.max(max, depth()); stack.pop();
        const inner = braceLoopDepth(code.slice(i + m[0].length, j - 1));
        max = Math.max(max, depth() + 1 + inner);
        i = j - 1; continue;
      }
      let k = j; while (k < code.length && /\s/.test(code[k])) k++;
      if (code[k] === '{') { pendingLoops++; i = k - 1; }
      else if (code[k] === ';') { i = k; }        // while (x--); — empty body
      else { singleLoops.push(stack.length); max = Math.max(max, depth()); i = k - 1; }
      continue;
    }
    const c = code[i];
    if (c === '{') {
      if (pendingLoops) { pendingLoops--; stack.push('loop'); max = Math.max(max, depth()); }
      else stack.push('block');
    } else if (c === '}') {
      stack.pop();
      while (singleLoops.length && singleLoops.at(-1) > stack.length) singleLoops.pop();
      while (singleLoops.length && singleLoops.at(-1) === stack.length && code.slice(i + 1).match(/^\s*(else|$)/) === null) singleLoops.pop();
    } else if (c === ';' && singleLoops.length && singleLoops.at(-1) === stack.length) {
      singleLoops.pop();
      while (singleLoops.length && singleLoops.at(-1) === stack.length) singleLoops.pop();
    }
  }
  return max;
}

// Deepest loop nesting — Python, by indentation (comprehensions count too)
function pythonLoopDepth(code) {
  const open = [];   // indents of enclosing loops
  let max = 0;
  for (const raw of code.split('\n')) {
    if (!raw.trim()) continue;
    const indent = raw.match(/^\s*/)[0].replace(/\t/g, '    ').length;
    while (open.length && open.at(-1) >= indent) open.pop();
    const line = raw.trim();
    const inline = (line.match(/\bfor\b[^:]*?\bin\b/g) || []).length - (/^(for|async for)\b/.test(line) ? 1 : 0);
    const isLoop = /^(for|while|async\s+for)\b.*:\s*$/.test(line) || /^(for|while)\b.*:\s*\S/.test(line);
    const here = open.length + (isLoop ? 1 : 0) + Math.max(0, inline);
    max = Math.max(max, here);
    if (isLoop && /:\s*$/.test(line)) open.push(indent);
  }
  return max;
}

export function loopDepth(code, lang = 'cpp') {
  const c = stripNoise(code, lang);
  return lang === 'python3' || lang === 'python' ? pythonLoopDepth(c) : braceLoopDepth(c);
}

// Each function's name and body (brace languages: by braces; Python: by indentation)
function functionsOf(c, lang) {
  if (lang === 'python3' || lang === 'python') {
    const lines = c.split('\n'), out = [];
    lines.forEach((l, i) => {
      const m = /^(\s*)def\s+(\w+)\s*\(/.exec(l);
      if (!m) return;
      let j = i + 1;
      while (j < lines.length && (!lines[j].trim() || lines[j].match(/^\s*/)[0].length > m[1].length)) j++;
      out.push({ name: m[2], body: lines.slice(i + 1, j).join('\n') });
    });
    return out;
  }
  const out = [];
  for (const m of c.matchAll(/(?:^|[\s*&>])(\w+)\s*\([^;{)]*\)\s*(?:const\s*)?(?:->\s*[\w<>:,\s*&]+)?\{/gm)) {
    if (['if', 'for', 'while', 'switch', 'catch', 'function', 'return'].includes(m[1])) continue;
    const open = m.index + m[0].length - 1;
    out.push({ name: m[1], body: c.slice(open + 1, matchClose(c, open, '{', '}') - 1) });
  }
  return out;
}

// How a self-calling function grows (no memo): 'exponential' (fib-like: each call
// branches on a smaller n), 'divide' (halves the range: merge sort → n log n), or
// null (calls itself once, walks a tree / linked list, or marks cells visited as in a
// grid DFS — each node is visited once, so the loops decide the cost).
export function recursionKind(code, lang = 'cpp', opts = {}) {
  const c = stripNoise(code, lang);
  if (/memo|\bdp\b|\bcache\b|lru_cache|@cache|unordered_map|HashMap|new Map\(/i.test(c)) return null;
  let kind = null;
  for (const { name, body } of functionsOf(c, lang)) {
    const calls = [...body.matchAll(new RegExp(`\\b${name}\\s*\\(([^()]*(?:\\([^()]*\\)[^()]*)*)\\)`, 'g'))].map(m => m[1]);
    // branching = two calls, or one call inside a loop (for each choice: go(j))
    const py = lang === 'python3' || lang === 'python';
    const inLoop = () => (py ? parsePythonLoops(body) : parseBraceLoops(body)).some(l => new RegExp(`\\b${name}\\s*\\(`).test(l.body));
    if (calls.length < 2 && !(calls.length === 1 && inLoop())) continue;
    const args = calls.join(' | ');
    if (/->\s*(left|right|next|children)|\.(left|right|next|children)\b|\bchild\b|\bnei|\bnext\b|\bnb\b/i.test(args)) continue;   // tree / graph walk
    if (new RegExp(`(->|\\.)\\s*(left|right|next)\\s*=\\s*(?:self\\.|this\\.)?${name}\\s*\\(`).test(body)) continue;            // builds a tree: node->left = build(…)
    if (/\b(visited|vis|seen|used)\b/i.test(body) || /\]\s*=\s*(""|-?\d+|true|false|True|False|'.')/.test(body)) {
      if (/\b(visited|vis|seen|used)\s*\[[^\]]*\]\s*=\s*(false|False|0)\b/.test(body)) return 'exponential';   // backtracking: unmarks again
      continue;                                                                                                   // grid / graph DFS
    }
    if (/\b(mid|m)\b|\/\s*2|>>\s*1/.test(args)) { kind ||= 'divide'; continue; }
    if (opts.info) opts.info.subtractsValue = /\b[a-zA-Z_]\w*\s*-\s*[a-zA-Z_(]/.test(args);   // go(target - c[i])
    return 'exponential';
  }
  return kind;
}

// A function that calls itself at least twice (branching), with no memo in sight
export const exponentialRecursion = (code, lang = 'cpp') => recursionKind(code, lang) === 'exponential';

export const usesSort = (code, lang) => /\bsort\s*\(|\bsorted\s*\(|\.sort\s*\(|Arrays\.sort|Collections\.sort|\bqsort\s*\(/.test(stripNoise(code, lang));

// One step that costs log n: a heap push/pop, an ordered set/map lookup or insert, a binary search.
// Done inside a loop it adds a log factor (n pushes = n log n). Hash containers stay O(1).
// → body => true/false, for this code's declared containers
export function logStepFinder(code, lang = 'cpp') {
  const c = String(code || '');
  const esc = n => n.replace(/[$]/g, '\\$');
  const names = (re, at = 1) => [...new Set([...c.matchAll(re)].map(m => m[at]).filter(Boolean))].map(esc);
  const tests = [];
  if (lang === 'python3' || lang === 'python') {
    tests.push(/\bheap(?:push|pop|pushpop|replace)\s*\(|\bbisect(?:_left|_right)?\s*\(|\binsort(?:_left|_right)?\s*\(/);
    const sl = names(/\b(\w+)\s*=\s*(?:sortedcontainers\.)?Sorted(?:List|Set|Dict)\s*\(/g);
    if (sl.length) tests.push(new RegExp(`\\b(?:${sl.join('|')})\\s*(?:\\.\\s*(?:add|remove|discard|pop|bisect_left|bisect_right|index|irange)\\b|\\[)`));
  } else if (lang === 'java') {
    const n = [...names(/\b(?:TreeMap|TreeSet|PriorityQueue)\s*<[^;=]*?>\s+(\w+)\s*[=;,)]/g), ...names(/\b(\w+)\s*=\s*new\s+(?:TreeMap|TreeSet|PriorityQueue)\b/g)];
    if (n.length) tests.push(new RegExp(`\\b(?:${[...new Set(n)].join('|')})\\s*\\.\\s*(?!size\\b|isEmpty\\b|peek\\b)\\w+\\s*\\(`));
    tests.push(/\b(?:Arrays|Collections)\.binarySearch\s*\(/);
  } else if (lang === 'javascript' || lang === 'typescript') {
    const n = names(/\b(\w+)\s*=\s*new\s+(?:Min|Max)?PriorityQueue\b/g);
    if (n.length) tests.push(new RegExp(`\\b(?:${n.join('|')})\\s*\\.\\s*(?:enqueue|dequeue|push|pop)\\s*\\(`));
  } else {   // C++ / C
    const n = names(/(?<![\w:])(?:std::)?(?:multiset|multimap|set|map|priority_queue)\s*<[^;{]*?>\s*&?\s*(\w+)\s*[;({=,)]/g);
    if (n.length) tests.push(new RegExp(`\\b(?:${n.join('|')})\\s*(?:\\.\\s*(?:insert|erase|find|count|lower_bound|upper_bound|push|pop|emplace|contains|equal_range)\\b|\\[)`));
    tests.push(/\b(?:lower_bound|upper_bound|binary_search|equal_range|bsearch)\s*\(/);
  }
  return body => tests.some(re => re.test(body));
}

// ── loop analysis: what each loop multiplies the work by ──
// Nesting alone over-counts: a binary search inside a loop is O(n log n), a
// sliding-window pointer that only moves forward is O(n) in total, a BFS's
// loop over neighbours is O(V + E). Each loop gets a factor:
//   'n'     a loop over the input                      → × n
//   'log'   halving / doubling, binary search, j += i  → × log n
//   'sqrt'  i * i <= n                                 → × √n
//   'const' a small fixed range (26 letters, 32 bits)  → × 1
//   'amort' a pointer that never resets inside an outer loop, or the
//           neighbours of a queue / stack being drained → adds no factor
// The cost is the most expensive path of nested loops.

const SMALL = 64;   // a literal bound up to this is a constant-size loop
const isSmallLiteral = t => /^\s*\d+\s*$/.test(t) && Number(t) <= SMALL;

// Brace languages: loops as a tree { kind, header, body, children }
function parseBraceLoops(code, from = 0, to = code.length) {
  const loops = [];
  const re = /\b(for|while)\s*\(|\.forEach\s*\(|\bdo\s*\{/g;
  re.lastIndex = from;
  let m;
  while ((m = re.exec(code)) && m.index < to) {
    const node = braceLoopAt(code, m.index, m[0]);
    if (!node) continue;
    loops.push(node);
    re.lastIndex = node.end;
  }
  return loops;
}

function matchClose(code, i, open, close) {   // i at the opening char → index after its partner
  let d = 0;
  for (let j = i; j < code.length; j++) {
    if (code[j] === open) d++;
    else if (code[j] === close && --d === 0) return j + 1;
  }
  return code.length;
}

// End of one statement starting at k (a block, a nested loop, or up to ';')
function statementEnd(code, k) {
  while (k < code.length && /\s/.test(code[k])) k++;
  if (code[k] === '{') return matchClose(code, k, '{', '}');
  const m = /^(for|while)\s*\(/.exec(code.slice(k, k + 12));
  if (m) {
    const h = matchClose(code, k + m[0].length - 1, '(', ')');
    return statementEnd(code, h);
  }
  if (/^if\s*\(/.test(code.slice(k, k + 4))) {
    let e = statementEnd(code, matchClose(code, code.indexOf('(', k), '(', ')'));
    const rest = /^\s*else\b/.exec(code.slice(e));
    if (rest) e = statementEnd(code, e + rest[0].length);
    return e;
  }
  let d = 0;
  for (let j = k; j < code.length; j++) {
    if ('([{'.includes(code[j])) d++;
    else if (')]}'.includes(code[j])) { if (d === 0) return j; d--; }
    else if (code[j] === ';' && d === 0) return j + 1;
  }
  return code.length;
}

function braceLoopAt(code, i, tok) {
  if (i > 0 && /\w/.test(code[i - 1]) && tok[0] !== '.') return null;
  if (tok.startsWith('do')) {
    const open = i + tok.length - 1, close = matchClose(code, open, '{', '}');
    const w = /^\s*while\s*\(/.exec(code.slice(close));
    const hEnd = w ? matchClose(code, close + w[0].length - 1, '(', ')') : close;
    return { kind: 'do', header: w ? code.slice(close + w[0].length, hEnd - 1) : '', body: code.slice(open + 1, close - 1),
             children: parseBraceLoops(code, open + 1, close - 1), end: hEnd };
  }
  const hOpen = i + tok.length - 1, hClose = matchClose(code, hOpen, '(', ')');
  const header = code.slice(hOpen + 1, hClose - 1);
  if (tok.startsWith('.forEach')) {
    return { kind: 'forEach', header: '', body: header, children: parseBraceLoops(code, hOpen + 1, hClose - 1), end: hClose };
  }
  let k = hClose; while (k < code.length && /\s/.test(code[k])) k++;
  if (code[k] === ';') return { kind: tok.startsWith('for') ? 'for' : 'while', header, body: '', children: [], end: k + 1 };
  const end = statementEnd(code, k);
  return { kind: tok.startsWith('for') ? 'for' : 'while', header, body: code.slice(k, end), children: parseBraceLoops(code, k, end), end };
}

const LOG_NAME = /^(LOG|LG|LOGN|LOGK|MAXLOG|MAX_LOG|K_LOG|BITS|log|lg|logn|logk|levels?|LEVELS?|H|height)$/;
const QUEUE_COND = /!\s*\w+\s*\.\s*(empty|isEmpty)\s*\(\s*\)|\.\s*size\s*\(\s*\)\s*(>|!=)\s*0|\.\s*length\s*(>|!==?)\s*0|^\s*\w+\s*\.\s*length\s*$/;
const ADJ = /\b(adj|graph|g|edges?|neighbou?rs?|children|nbrs?|tree)\b\s*[\[.]/i;

// ── patterns where a nested loop does at most n steps IN TOTAL (amortised) ──
const POPS = /\.(pop|pop_back|pop_front|pollLast|pollFirst|removeLast|removeFirst|shift|popleft)\s*\(/;
const DIRS = /\b(dirs?|directions?|moves|deltas?|offsets?|neighbou?rs4|d4|d8)\b\s*\)?\s*$/i;
// a cell / node marked as seen: grid[x][y] = '0', visited[v] = true, seen.insert(v), seen.add(v)
const MARKS = /(\w+)\s*(?:\[[^\]]*\]\s*)+=\s*(""|true|True|-?\d+)\s*;?|\b(\w+)\s*\.\s*(insert|add)\s*\(/;
// the variable an enclosing loop walks: i in "int i = 0; …", row in "auto& row : grid", x in "x of xs" / "x in xs"
function loopVar(loop) {
  const h = loop?.header || '';
  if (h.split(';').length === 3) return (/(\w+)\s*=/.exec(h.split(';')[0]) || [])[1];
  return (/(\w+)\s*(?:\]|\))?\s*(?::|\bof\b|\bin\b)\s/.exec(h) || [])[1];
}
// for (j = 0; j < lists[i].size(); j++) inside for (i …) over lists — or adj[x].size() while draining a
// queue: the inner lists together hold the input (each edge / dependency once), not n × n
function jagged(bound, outer, inQueue, size = 'size') {
  if (!outer) return false;
  const m = new RegExp(`^(\\w+)\\s*(?:\\[\\s*(\\w+)\\s*\\]|\\.\\s*get\\s*\\(\\s*(\\w+)\\s*\\))${size ? '\\s*\\.\\s*(?:size\\s*\\(\\s*\\)|length)' : ''}$`).exec(String(bound).trim());
  if (!m) return false;
  const idx = m[2] || m[3];
  return idx === loopVar(outer) || inQueue || ADJ.test(m[1] + '[');
}
// Is the loop at most n steps in total across all runs of the outer loop?
function amortised(loop, outer, python) {
  if (!outer) return false;
  const h = loop.header, b = loop.body, rest = outer.body.replace(b, '');
  const and = python ? /\band\b/ : /&&/;
  // monotonic stack / deque: "while (!st.empty() && …) st.pop()" — each item is pushed and popped once
  if (loop.kind === 'while' && and.test(h) && POPS.test(b)) {
    const first = h.split(and)[0].trim();
    if (python ? /^(not\s+)?\w+$|^len\(\w+\)/.test(first) : QUEUE_COND.test(first) || /^!?\s*\w+\s*\.\s*(length|size\(\))/.test(first)) return true;
  }
  // BFS / DFS from every cell with ONE shared visited mark: each cell enters the queue once
  const mark = MARKS.exec(b);
  if (loop.kind === 'while' && (python ? pyQueue(h) : QUEUE_COND.test(h)) && mark) {
    const name = mark[1] || mark[3];
    if (!new RegExp(`\\b${name}\\s*(=[^=]|\\(|\\{)|\\b${name}\\s*\\.\\s*(clear|assign|fill)\\b|fill\\s*\\(\\s*${name}`).test(rest)) return true;
  }
  // longest consecutive: "if (!s.count(x - 1)) while (s.count(x + len))" — only from the start of a run
  if (loop.kind === 'while' && (python ? /\bin\s+\w+\s*$/.test(h) : /\.(count|contains|has|find)\s*\(/.test(h))
      && (python ? /\bnot\s+in\b/ : /!\s*\w+\s*\.\s*(count|contains|has)\s*\(/).test(rest)) return true;
  // for (x : bucket[i]) inside for (i …), for (x : row) inside for (row : grid): the outer loop's pieces add up to the input
  const v = loopVar(outer);
  if (v && loop.kind !== 'while' && new RegExp(`(?::|\\bof\\b|\\bin\\b)\\s*\\w+\\s*\\[\\s*${v}\\s*\\]\\s*\\)?\\s*:?\\s*$|(?::|\\bof\\b|\\bin\\b)\\s*${v}\\s*:?\\s*$`).test(h)) return true;
  return false;
}
// The range is halved (n = half with half = (n + 1) / 2), or narrowed around a pivot (quickselect)
function shrinks(h, b, vars, python) {
  const div = python ? /\/\/\s*2|>>\s*1/ : /\/\s*2|>>\s*1/;
  if (vars.some(v => {
    const w = new RegExp(`\\b${v}\\s*=\\s*(\\w+)\\s*;?\\s*$`, 'm').exec(b)?.[1];
    return new RegExp(`\\b${v}\\s*=[^=;\\n]*\\b${v}\\b[^;\\n]*(${div.source})`).test(b) || (w && new RegExp(`\\b${w}\\s*=[^=;\\n]*(${div.source})`).test(b));
  })) return true;
  const lo = /\b(l|lo|low|left|start)\s*=\s*(\w+)\s*\+\s*1\b/.exec(b), hi = /\b(r|hi|high|right|end)\s*=\s*(\w+)\s*-\s*1\b/.exec(b);
  return !!(lo && hi && lo[2] !== lo[1] && hi[2] !== hi[1] && lo[2] === hi[2]);
}

// The factor of one loop (brace languages). outer: the enclosing loop node or null; inQueue: inside a queue/stack drain
function braceFactor(loop, outer, inQueue) {
  const h = loop.header, b = loop.body;
  if (loop.kind === 'for' && h.split(';').length === 3) {
    const [init, cond, step] = h.split(';');
    if (/(\*=|\/=|<<=|>>=)\s*\w|\w+\s*=\s*\w+\s*[*/]\s*\d|\w+\s*=\s*\w+\s*(<<|>>)/.test(step)) return 'log';
    if (/\w+\s*\*\s*\w+\s*<=?/.test(cond) && /\b(\w+)\s*\*\s*\1\b/.test(cond)) return 'sqrt';
    const bound = /<=?\s*([^&|]+?)\s*$/.exec(cond.trim())?.[1] || '';   // counting UP to a small number (counting down to 0 is not small)
    // a small literal, or a character literal ('z' — blanked to "" with the strings)
    if (isSmallLiteral(bound) || /'[a-zA-Z]'|^""$/.test(bound.trim())) return 'const';
    // counting DOWN from a small number to a small number: for (v = 50; v >= 1; v--)
    if (/^\s*\w+\s*>=?\s*-?\d+\s*$/.test(cond) && isSmallLiteral(/=\s*(\d+)\s*$/.exec(init)?.[1] || 'x')) return 'const';
    // up to a LOG-like bound (binary lifting: LOG = number of bits of k)
    if (LOG_NAME.test(bound.trim())) return 'log';
    if (/\+=\s*[a-zA-Z_]\w*\s*$/.test(step) || /=\s*\w+\s*\+\s*[a-zA-Z_]\w*\s*$/.test(step)) return outer ? 'log' : 'n';   // j += i: harmonic
    if (jagged(bound, outer, inQueue)) return 'amort';
    return 'n';
  }
  if (loop.kind === 'for' || loop.kind === 'forEach') {   // for (x : v)
    if (DIRS.test(h) || /:\s*\{/.test(h)) return 'const';   // the 4 directions
    if (inQueue && (ADJ.test(h) || /\[\s*\w+\s*\]\s*$/.test(h))) return 'amort';
    // for (v : children[u]) inside a loop over the nodes: all the lists together hold the edges
    if (outer && /(?::|\bof\b)\s*(adj|graph|g|children|kids|child|nbrs?|neighbou?rs?|tree|edges?|out|in)\s*\[/i.test(h)) return 'amort';
    if (amortised(loop, outer, false)) return 'amort';
    return 'n';
  }
  // while / do-while
  // a hand-made hash table's probe (C): idx = (idx + 1) % cap / & mask — expected O(1) steps
  if (/\b(\w+)\s*=\s*\(\s*\1\s*\+\s*1\s*\)\s*(%\s*(?!MOD\b|mod\b|M\b|\d)\w|&\s*\w*mask)/i.test(b)) return 'const';
  if (amortised(loop, outer, false)) return 'amort';
  if (QUEUE_COND.test(h)) return 'n';
  const vars = [...h.matchAll(/\b([a-zA-Z_]\w*)\b/g)].map(m => m[1]).filter(v => !/^(true|false|size|length|empty|int|long)$/.test(v));
  if (/\bmid\b|\bm\s*=\s*\(?\s*\w+\s*\+/.test(b) || vars.some(v => new RegExp(`\\b${v}\\s*(/=|>>=|\\*=|<<=)|\\b${v}\\s*=\\s*${v}\\s*[/*>]`).test(b))) return 'log';
  if (shrinks(h, b, vars, false)) return 'log';
  if (outer && amortisedPointer(b, outer.body, vars, false)) return 'amort';
  return 'n';
}

// Sliding window / two pointers: the inner loop moves a pointer (++, --, += 1)
// that is in its condition or used as an index, and that was set BEFORE the
// outer loop and is never reset inside it → it moves at most n times in total.
function amortisedPointer(body, outerBody, condVars, python) {
  const next = v => `|\\b${v}\\s*=\\s*${v}\\s*(->|\\.)\\s*next\\b`;   // a linked-list pointer moving on
  const step = v => python ? new RegExp(`\\b${v}\\s*(\\+=|-=)\\s*1\\b` + next(v)) : new RegExp(`(\\+\\+|--)\\s*${v}\\b|\\b${v}\\s*(\\+\\+|--|\\+=\\s*1\\b|-=\\s*1\\b)` + next(v));
  const candidates = [...new Set([...body.matchAll(/\b([a-zA-Z_]\w*)\b/g)].map(m => m[1]))].filter(v => step(v).test(body));
  const pointers = candidates.filter(v => condVars.includes(v) || new RegExp(`\\[[^\\]]*\\b${v}\\b[^\\]]*\\]`).test(body));
  if (!pointers.length) return false;
  const rest = outerBody.replace(body, '');
  const reset = v => python ? new RegExp(`(^|\\n)\\s*${v}\\s*=[^=]|\\b${v}\\s*,\\s*\\w+\\s*=|\\w+\\s*,\\s*${v}\\s*=`).test(rest)
                            : new RegExp(`\\b${v}\\s*=[^=]|\\b(int|long|auto|let|var|size_t|const)\\s+(?:[^;]*?,\\s*)?\\*?\\s*${v}\\s*[=;,]`).test(rest);
  return pointers.every(v => !reset(v));
}

const FACTOR = { n: [1, 0], log: [0, 1], sqrt: [0.5, 0], const: [0, 0], amort: [0, 0] };

// → { power, logs } of the most expensive nesting path. callCost(body): the cost
// of the helper functions this loop's body calls (a loop calling a helper that
// loops over the input is nested work too)
function worstPath(loops, factorOf, outer = null, inQueue = false, callCost = () => ({ power: 0, logs: 0 }), isQueue = (l, f) => f === 'n' && QUEUE_COND.test(l.header || '')) {
  let best = { power: 0, logs: 0 };
  const more = (x, y) => x.power > y.power || (x.power === y.power && x.logs > y.logs);
  for (const l of loops) {
    const f = factorOf(l, outer, inQueue);
    const [p, g] = FACTOR[f];
    const queue = inQueue || isQueue(l, f);
    let inner = worstPath(l.children, factorOf, l, queue, callCost, isQueue);
    const called = callCost(l.body || '');
    if (more(called, inner)) inner = called;
    const c = { power: p + inner.power, logs: g + inner.logs };
    if (more(c, best)) best = c;
  }
  return best;
}

// Python: loops by indentation
function parsePythonLoops(code) {
  const lines = code.split('\n').map(raw => ({ raw, indent: raw.match(/^\s*/)[0].replace(/\t/g, '    ').length, text: raw.trim() })).filter(l => l.text);
  const build = (from, to, minIndent) => {
    const out = [];
    for (let i = from; i < to; i++) {
      const l = lines[i];
      if (l.indent < minIndent) break;
      const m = /^(?:async\s+)?(for|while)\b(.*):\s*(.*)$/.exec(l.text);
      if (!m) {
        // comprehension loops on one line: each 'for … in' nests
        const comp = (l.text.match(/\bfor\b[^:]*?\bin\b/g) || []).length;
        if (comp) { let node = null; for (let c = 0; c < comp; c++) node = { kind: 'for', header: 'in ', body: '', children: node ? [node] : [] }; out.push(node); }
        continue;
      }
      let j = i + 1; while (j < to && lines[j].indent > l.indent) j++;
      const body = lines.slice(i + 1, j).map(x => x.raw).join('\n') + (m[3] ? '\n' + m[3] : '');
      out.push({ kind: m[1], header: m[2].trim(), body, children: build(i + 1, j, l.indent + 1), end: j });
      i = j - 1;
    }
    return out;
  };
  return build(0, lines.length, 0);
}

function pythonFactor(loop, outer, inQueue) {
  const h = loop.header, b = loop.body;
  if (loop.kind === 'for') {
    const r = /\brange\s*\(([^)]*)\)/.exec(h);
    if (r) {
      const args = r[1].split(',').map(x => x.trim());
      if (args.length === 3 && /^[a-zA-Z_]\w*$/.test(args[2])) return outer ? 'log' : 'n';   // range(i, n, i): harmonic
      if (isSmallLiteral(args.at(args.length === 1 ? 0 : 1))) return 'const';
    }
    if (/ascii_(lowercase|uppercase|letters)|in\s+['"][a-z]+['"]/.test(h)) return 'const';
    if (DIRS.test(h) || /\bin\s*[\[(]\s*[\[(]\s*-?\d/.test(h)) return 'const';   // the 4 directions
    if (inQueue && ADJ.test(h + '.')) return 'amort';
    if (outer && /\bin\s+(adj|graph|g|children|kids|child|nbrs?|neighbou?rs?|tree|edges?|out|inn)\s*\[/i.test(h)) return 'amort';
    if (r && jagged(/^len\((.*?)\)?$/.exec(r[1].split(',').map(x => x.trim()).at(r[1].includes(',') ? 1 : 0) || '')?.[1] || '', outer, inQueue, '')) return 'amort';
    if (r && LOG_NAME.test(r[1].split(',').map(x => x.trim()).at(r[1].includes(',') ? 1 : 0) || '')) return 'log';
    if (amortised(loop, outer, true)) return 'amort';
    return 'n';
  }
  if (amortised(loop, outer, true)) return 'amort';
  if (pyQueue(h) || /^len\(\s*\w+\s*\)\s*(>\s*0)?$/.test(h.trim())) return 'n';   // while q: — draining a queue / stack
  const vars = [...h.matchAll(/\b([a-zA-Z_]\w*)\b/g)].map(m => m[1]).filter(v => !/^(and|or|not|len|True|False|None|in|is)$/.test(v));
  if (/\bmid\b/.test(b) || vars.some(v => new RegExp(`\\b${v}\\s*(//=|>>=|\\*=|<<=)|\\b${v}\\s*=\\s*${v}\\s*(//|>>|\\*)`).test(b))) return 'log';
  if (shrinks(h, b, vars, true)) return 'log';
  if (outer && amortisedPointer(b, outer.body, vars, true)) return 'amort';
  return 'n';
}
const pyQueue = h => /^(q|queue|dq|deque|stack|st|heap|pq|frontier|todo|bfs)\w*$/i.test(String(h).trim());

// → { power, logs } for the code (most expensive loop nest, helpers included)
export function loopCost(code, lang = 'cpp') {
  const c = stripNoise(code, lang);
  const py = lang === 'python3' || lang === 'python';
  const parse = py ? parsePythonLoops : parseBraceLoops;
  const factor = py ? pythonFactor : braceFactor;
  const isQueue = py ? (l => l.kind === 'while' && pyQueue(l.header)) : undefined;
  // each helper's own cost (one level: a helper's calls to other helpers are not followed)
  // a helper that only walks linked lists (merge, split) uses up the nodes it walks: calling it
  // inside a loop over those lists adds no factor (merge sort on a list stays n log n)
  const listWalk = body => { const ls = parse(body); return ls.length > 0 && ls.every(l => /\b(\w+)\s*=\s*\w+\s*(->|\.)\s*next\b/.test(l.body)); };
  const own = Object.fromEntries(functionsOf(c, lang).filter(f => !listWalk(f.body))
    .map(f => [f.name, worstPath(parse(f.body), factor, null, false, undefined, isQueue)]));
  const logStep = logStepFinder(c, lang);
  const callCost = body => {
    let best = logStep(body) ? { power: 0, logs: 1 } : { power: 0, logs: 0 };   // a heap / ordered-map / binary-search step
    for (const [name, cost] of Object.entries(own)) {
      if (!cost.power && !cost.logs) continue;
      if (new RegExp(`(?<![\\w.])(?:self\\.|this\\.)?${name}\\s*\\(`).test(body.replace(new RegExp(`\\bdef\\s+${name}\\b`), ''))
          && (cost.power > best.power || (cost.power === best.power && cost.logs > best.logs))) best = cost;
    }
    return best;
  };
  return worstPath(parse(c), factor, null, false, callCost, isQueue);
}

const SUP = { 2: '²', 3: '³', 4: '⁴' };
// → { label: 'O(n²)', power, log, ops(n) } for the code's rough cost
const POW = p => (p === 0.5 ? '√n' : p === 1 ? 'n' : p === 1.5 ? 'n√n' : Number.isInteger(p) ? `n${SUP[p] || '^' + p}` : `n^${p}`);
export function estimateCost(code, lang = 'cpp') {
  const info = {};
  const rec = recursionKind(code, lang, { info });
  if (rec === 'exponential') return { label: 'O(2ⁿ)', exponential: true, subtractsValue: !!info.subtractsValue, ops: n => n > 60 ? Infinity : 2 ** n };
  let { power, logs } = loopCost(code, lang);
  // A sort, or a divide-and-conquer recursion (merge sort), is n log n on its own
  if ((rec === 'divide' || usesSort(code, lang)) && (power < 1 || (power === 1 && logs === 0))) { power = 1; logs = Math.max(logs, 1); }
  const lg = logs === 0 ? '' : logs === 1 ? ' log n' : ` log${SUP[logs] || '^' + logs} n`;
  const label = power === 0 ? (logs ? `O(log${logs > 1 ? SUP[logs] || '^' + logs : ''} n)` : 'O(1)') : `O(${POW(power)}${lg})`;
  return { label, power, log: logs > 0, logs, ops: n => n ** power * Math.log2(Math.max(2, n)) ** logs };
}

// What fits in ~10^8 operations for a given n
export function targetFor(n) {
  if (n <= 12) return 'O(n!) or O(2ⁿ)';
  if (n <= 25) return 'O(2ⁿ)';
  if (n <= 500) return 'O(n³)';
  if (n <= 5000) return 'O(n²)';
  if (n <= 1e6) return 'O(n log n)';
  return 'O(n) or O(log n)';
}

// "100000" → "10^5", "20000" → "2 × 10^4"
export function prettyBound(n) {
  if (n < 1000) return String(n);
  const exp = Math.floor(Math.log10(n));
  const coef = n / 10 ** exp;
  return Number.isInteger(coef) ? (coef === 1 ? `10^${exp}` : `${coef} × 10^${exp}`) : String(n);
}

// → { message, label, bound, target } when the code looks too slow, else null
// The automatic warning (on Run/Submit, no click) speaks only when the estimate is FAR over
// the limit: on 100 random problems, warning at 10^8 raised false alarms on 15% of correct
// solutions; at 10^12 on 1.5%. Closer calls are for the AI check (the "Check speed" button).
export const AUTO_MIN_OPS = 1e12;

// refs: the problem's VERIFIED solutions [{ code, lang }] when there are any. The estimate's blind
// spots are per problem (a value-sized n, a hand-made hash table, grid runs): when it reads the
// known-good solution as just as slow, the user's code is not flagged for it either.
export function tleWarning(statement, code, lang = 'cpp', { minOps = BUDGET, refs = [] } = {}) {
  if (!String(code || '').trim()) return null;
  const c = maxConstraint(statement);
  if (!c) return null;
  const cost = estimateCost(code, lang);
  const refOps = refs.filter(r => String(r?.code || '').trim()).map(r => {
    try { const e = estimateCost(r.code, r.lang); return e.exponential ? Infinity : e.ops(c.bound); } catch { return 0; }
  });
  if (refOps.length && (cost.exponential ? Infinity : cost.ops(c.bound)) <= Math.max(...refOps) * 1.0001) return null;
  // recursion that spends a VALUE (go(target - c[i]), go(amount - coin)): its depth is that value's
  // limit, not the list's length — small (target <= 40, pruned search) → fine; big (amount <= 10^4) → that n
  let n = c.bound;
  if (cost.exponential && cost.subtractsValue) {
    const v = /\b(target|amount|sum|total|k)\b[^<≤\n]{0,20}(?:<=|≤)\s*([\d.\s*x×·^⁰¹²³⁴⁵⁶⁷⁸⁹e]+?)\s*(?:$|,|\.\s|\n)/im.exec(String(statement));
    const vb = v ? parseBound(v[2]) : NaN;
    if (Number.isFinite(vb)) { if (vb <= 60) return null; n = Math.max(n, vb); }
  }
  if (cost.ops(n) <= Math.max(BUDGET, minOps)) return null;
  const target = targetFor(n);
  const what = cost.exponential ? 'Your recursion branches (calls itself more than once) with no memo, which looks like O(2ⁿ)'
             : cost.power >= 2 ? `Your nested loops look like ${cost.label}` : `Your code looks like ${cost.label}`;   // power ≥ 2 only when no inner loop is a binary search, a fixed range or an amortised pointer
  return {
    label: cost.label, bound: n, target,
    message: `${what}. With n up to ${prettyBound(n)} this may time out; aim for about ${target}.`
  };
}
