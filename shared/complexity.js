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

// A constraint about SIZE (how many items), not about values
const SIZE_HINT = /\.length|\.size\(?\)?|\blen\(|\bn\b|\bm\b|\bk\b|number of|count|size|nodes|edges|rows|cols|columns|queries|words|points|intervals/i;

// → { bound, text } for the largest size bound, or null
export function maxConstraint(statement) {
  let best = null;
  const lines = String(statement || '').split(/\n|;/);
  for (const line of lines) {
    for (const m of line.matchAll(/([^<≤=\n]{0,60}?)\s*(?:<=|≤|<)\s*([\d.\s*x×·^⁰¹²³⁴⁵⁶⁷⁸⁹e]+?)(?=\s*(?:$|,|\.\s|\)|[a-z]))/gi)) {
      const left = m[1];
      if (!SIZE_HINT.test(left) || /\[[^\]]*\]\s*$/.test(left.trim()) && !/\.length|size/i.test(left)) continue;
      const bound = parseBound(m[2]);
      if (!Number.isFinite(bound) || bound < 2) continue;
      if (!best || bound > best.bound) best = { bound, text: m[2].trim().replace(/\s+/g, ' ') };
    }
  }
  return best;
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

// A function that calls itself at least twice, with no memo in sight
export function exponentialRecursion(code, lang = 'cpp') {
  const c = stripNoise(code, lang);
  if (/memo|\bdp\b|\bcache\b|lru_cache|@cache|unordered_map|HashMap|new Map\(/i.test(c)) return false;
  const names = lang === 'python3' || lang === 'python'
    ? [...c.matchAll(/\bdef\s+(\w+)\s*\(/g)].map(m => m[1])
    : [...c.matchAll(/(?:^|[\s*&>])(\w+)\s*\([^;{)]*\)\s*(?:const\s*)?\{/gm)].map(m => m[1])
        .filter(n => !['if', 'for', 'while', 'switch', 'catch', 'function'].includes(n));
  return names.some(n => (c.match(new RegExp(`\\b${n}\\s*\\(`, 'g')) || []).length >= 3);   // definition + 2 calls
}

export const usesSort = (code, lang) => /\bsort\s*\(|\bsorted\s*\(|\.sort\s*\(|Arrays\.sort|Collections\.sort/.test(stripNoise(code, lang));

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

const QUEUE_COND = /!\s*\w+\s*\.\s*(empty|isEmpty)\s*\(\s*\)|\.\s*size\s*\(\s*\)\s*(>|!=)\s*0|\.\s*length\s*(>|!==?)\s*0|^\s*\w+\s*\.\s*length\s*$/;
const ADJ = /\b(adj|graph|g|edges?|neighbou?rs?|children|nbrs?|tree)\b\s*[\[.]/i;

// The factor of one loop (brace languages). outer: the enclosing loop node or null; inQueue: inside a queue/stack drain
function braceFactor(loop, outer, inQueue) {
  const h = loop.header, b = loop.body;
  if (loop.kind === 'for' && h.split(';').length === 3) {
    const [init, cond, step] = h.split(';');
    if (/(\*=|\/=|<<=|>>=)\s*\w|\w+\s*=\s*\w+\s*[*/]\s*\d|\w+\s*=\s*\w+\s*(<<|>>)/.test(step)) return 'log';
    if (/\w+\s*\*\s*\w+\s*<=?/.test(cond) && /\b(\w+)\s*\*\s*\1\b/.test(cond)) return 'sqrt';
    const bound = /[<>]=?\s*([^&|]+?)\s*$/.exec(cond.trim())?.[1] || '';
    // a small literal, or a character literal ('z' — blanked to "" with the strings)
    if (isSmallLiteral(bound) || /'[a-zA-Z]'|^""$/.test(bound.trim())) return 'const';
    if (/^\s*\w+\s*>=?\s*0\s*$/.test(cond) && isSmallLiteral(/=\s*(\d+)\s*$/.exec(init)?.[1] || 'x')) return 'const';
    if (/\+=\s*[a-zA-Z_]\w*\s*$/.test(step) || /=\s*\w+\s*\+\s*[a-zA-Z_]\w*\s*$/.test(step)) return outer ? 'log' : 'n';   // j += i: harmonic
    return 'n';
  }
  if (loop.kind === 'for' || loop.kind === 'forEach') {   // for (x : v)
    if (inQueue && (ADJ.test(h) || /\[\s*\w+\s*\]\s*$/.test(h))) return 'amort';
    return 'n';
  }
  // while / do-while
  if (QUEUE_COND.test(h)) return 'n';
  const vars = [...h.matchAll(/\b([a-zA-Z_]\w*)\b/g)].map(m => m[1]).filter(v => !/^(true|false|size|length|empty|int|long)$/.test(v));
  if (/\bmid\b|\bm\s*=\s*\(?\s*\w+\s*\+/.test(b) || vars.some(v => new RegExp(`\\b${v}\\s*(/=|>>=|\\*=|<<=)|\\b${v}\\s*=\\s*${v}\\s*[/*>]`).test(b))) return 'log';
  if (outer && amortisedPointer(b, outer.body, vars, false)) return 'amort';
  return 'n';
}

// Sliding window / two pointers: the inner loop moves a pointer (++, --, += 1)
// that is in its condition or used as an index, and that was set BEFORE the
// outer loop and is never reset inside it → it moves at most n times in total.
function amortisedPointer(body, outerBody, condVars, python) {
  const step = v => python ? new RegExp(`\\b${v}\\s*(\\+=|-=)\\s*1\\b`) : new RegExp(`(\\+\\+|--)\\s*${v}\\b|\\b${v}\\s*(\\+\\+|--|\\+=\\s*1\\b|-=\\s*1\\b)`);
  const candidates = [...new Set([...body.matchAll(/\b([a-zA-Z_]\w*)\b/g)].map(m => m[1]))].filter(v => step(v).test(body));
  const pointers = candidates.filter(v => condVars.includes(v) || new RegExp(`\\[[^\\]]*\\b${v}\\b[^\\]]*\\]`).test(body));
  if (!pointers.length) return false;
  const rest = outerBody.replace(body, '');
  const reset = v => python ? new RegExp(`(^|\\n)\\s*${v}\\s*=[^=]|\\b${v}\\s*,\\s*\\w+\\s*=|\\w+\\s*,\\s*${v}\\s*=`).test(rest)
                            : new RegExp(`\\b${v}\\s*=[^=]|\\b(int|long|auto|let|var|size_t|const)\\s+[^;]*\\b${v}\\b`).test(rest);
  return pointers.every(v => !reset(v));
}

const FACTOR = { n: [1, 0], log: [0, 1], sqrt: [0.5, 0], const: [0, 0], amort: [0, 0] };

// → { power, logs } of the most expensive nesting path
function worstPath(loops, factorOf, outer = null, inQueue = false) {
  let best = { power: 0, logs: 0 };
  for (const l of loops) {
    const f = factorOf(l, outer, inQueue);
    const [p, g] = FACTOR[f];
    const queue = inQueue || (f === 'n' && QUEUE_COND.test(l.header || ''));
    const inner = worstPath(l.children, factorOf, l, queue);
    const c = { power: p + inner.power, logs: g + inner.logs };
    if (c.power > best.power || (c.power === best.power && c.logs > best.logs)) best = c;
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
    if (inQueue && ADJ.test(h + '.')) return 'amort';
    return 'n';
  }
  if (pyQueue(h) || /^len\(\s*\w+\s*\)\s*(>\s*0)?$/.test(h.trim())) return 'n';   // while q: — draining a queue / stack
  const vars = [...h.matchAll(/\b([a-zA-Z_]\w*)\b/g)].map(m => m[1]).filter(v => !/^(and|or|not|len|True|False|None|in|is)$/.test(v));
  if (/\bmid\b/.test(b) || vars.some(v => new RegExp(`\\b${v}\\s*(//=|>>=|\\*=|<<=)|\\b${v}\\s*=\\s*${v}\\s*(//|>>|\\*)`).test(b))) return 'log';
  if (outer && amortisedPointer(b, outer.body, vars, true)) return 'amort';
  return 'n';
}
const pyQueue = h => /^(q|queue|dq|deque|stack|st|heap|pq|frontier|todo|bfs)\w*$/i.test(String(h).trim());

// → { power, logs } for the code (most expensive loop nest)
export function loopCost(code, lang = 'cpp') {
  const c = stripNoise(code, lang);
  if (lang === 'python3' || lang === 'python') {
    const factor = (l, outer, inQueue) => pythonFactor(l, outer, inQueue);
    const walk = (loops, outer = null, inQueue = false) => {
      let best = { power: 0, logs: 0 };
      for (const l of loops) {
        const [p, g] = FACTOR[factor(l, outer, inQueue)];
        const inner = walk(l.children, l, inQueue || (l.kind === 'while' && pyQueue(l.header)));
        const r = { power: p + inner.power, logs: g + inner.logs };
        if (r.power > best.power || (r.power === best.power && r.logs > best.logs)) best = r;
      }
      return best;
    };
    return walk(parsePythonLoops(c));
  }
  return worstPath(parseBraceLoops(c), braceFactor);
}

const SUP = { 2: '²', 3: '³', 4: '⁴' };
// → { label: 'O(n²)', power, log, ops(n) } for the code's rough cost
const POW = p => (p === 0.5 ? '√n' : p === 1 ? 'n' : p === 1.5 ? 'n√n' : Number.isInteger(p) ? `n${SUP[p] || '^' + p}` : `n^${p}`);
export function estimateCost(code, lang = 'cpp') {
  if (exponentialRecursion(code, lang)) return { label: 'O(2ⁿ)', exponential: true, ops: n => n > 60 ? Infinity : 2 ** n };
  let { power, logs } = loopCost(code, lang);
  // A sort is n log n on its own
  if (usesSort(code, lang) && (power < 1 || (power === 1 && logs === 0))) { power = 1; logs = Math.max(logs, 1); }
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
export function tleWarning(statement, code, lang = 'cpp') {
  if (!String(code || '').trim()) return null;
  const c = maxConstraint(statement);
  if (!c) return null;
  const cost = estimateCost(code, lang);
  if (cost.ops(c.bound) <= BUDGET) return null;
  const target = targetFor(c.bound);
  const what = cost.exponential ? 'Your recursion calls itself twice with no memo, which looks like O(2ⁿ)'
             : cost.power >= 2 ? `Your nested loops look like ${cost.label}` : `Your code looks like ${cost.label}`;   // power ≥ 2 only when no inner loop is a binary search, a fixed range or an amortised pointer
  return {
    label: cost.label, bound: c.bound, target,
    message: `${what}. With n up to ${prettyBound(c.bound)} this may time out; aim for about ${target}.`
  };
}
