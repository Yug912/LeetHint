// tools/lang-examples.mjs — run a Java, Python or JavaScript solution on
// LeetCode's own examples (Feature 4: the translations are tested before they
// are saved). Same inputs, expected outputs and answer comparison as the C++
// check (tools/examples.mjs); local interpreters/compilers only, no AI call.
//
//   await runExamplesLang('two-sum', 'python3', code)
//   → { ok: true, passed: 3, total: 3 }
//   → { ok: false, passed: 1, total: 3, failures: [{ input, expected, got } | { error }] }
//   → { ok: false, skipped: '<why the examples can't decide>' }

import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { htmlToText } from '../shared/html-text.js';
import { ANY_ORDER, expectedOutputs, statementInputs, normalise, sameAnswer } from './examples.mjs';

export const RUN_LANGS = ['python3', 'javascript', 'java'];
const SUPPORTED = /^(integer|long|double|boolean|string|character|ListNode|TreeNode)(\[\])*$|^list<.+>$/;
const parse = s => { try { return JSON.parse(s); } catch { return s; } };

// Where the tools are (JDK from Homebrew: macOS's /usr/bin/java is only a stub)
export function toolPaths() {
  const jdk = ['/opt/homebrew/opt/openjdk/bin', '/usr/local/opt/openjdk/bin'].find(d => existsSync(join(d, 'javac'))) || '';
  return { python3: 'python3', node: process.execPath, javac: jdk ? join(jdk, 'javac') : '', java: jdk ? join(jdk, 'java') : '' };
}

// ── Python ──
const PY_PRELUDE = `import sys, json, math, heapq, bisect, itertools, functools, collections, string, re, operator, random
from typing import *
from collections import *
from heapq import *
from bisect import *
from itertools import *
from functools import *
from math import *
sys.setrecursionlimit(1000000)
class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val; self.next = next
class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val; self.left = left; self.right = right
def _mk_list(v):
    d = ListNode(); t = d
    for x in v: t.next = ListNode(x); t = t.next
    return d.next
def _mk_tree(v):
    if not v or v[0] is None: return None
    r = TreeNode(v[0]); q = deque([r]); i = 1
    while q and i < len(v):
        n = q.popleft()
        if i < len(v) and v[i] is not None: n.left = TreeNode(v[i]); q.append(n.left)
        i += 1
        if i < len(v) and v[i] is not None: n.right = TreeNode(v[i]); q.append(n.right)
        i += 1
    return r
def _ser(x):
    if isinstance(x, ListNode):
        o = []
        while x: o.append(x.val); x = x.next
        return o
    if isinstance(x, TreeNode):
        o = []; q = deque([x])
        while q:
            n = q.popleft()
            if n is None: o.append(None); continue
            o.append(n.val); q.append(n.left); q.append(n.right)
        while o and o[-1] is None: o.pop()
        return o
    if isinstance(x, (list, tuple)): return [_ser(y) for y in x]
    return x
`;

function pythonProgram(code, meta, cases) {
  return `${PY_PRELUDE}
def _conv(t, x):
    if x is None: return None
    if t.endswith('[]'): return [_conv(t[:-2], y) for y in x]
    if t.startswith('list<'): return [_conv(t[5:-1], y) for y in x]
    if t == 'ListNode': return _mk_list(x)
    if t == 'TreeNode': return _mk_tree(x)
    return x
${code}

_CASES = json.loads(${JSON.stringify(JSON.stringify(cases))})
_TYPES = ${JSON.stringify(meta.params.map(p => p.type))}
for _args in _CASES:
    _a = [_conv(t, x) for t, x in zip(_TYPES, _args)]
    _r = getattr(Solution(), ${JSON.stringify(meta.name)})(*_a)
    print(json.dumps(_ser(_r)))
`;
}

// ── JavaScript ──
const JS_PRELUDE = `function ListNode(val, next) { this.val = (val === undefined ? 0 : val); this.next = (next === undefined ? null : next); }
function TreeNode(val, left, right) { this.val = (val === undefined ? 0 : val); this.left = (left === undefined ? null : left); this.right = (right === undefined ? null : right); }
function __mkList(v) { const d = new ListNode(); let t = d; for (const x of v) { t.next = new ListNode(x); t = t.next; } return d.next; }
function __mkTree(v) { if (!v.length || v[0] === null) return null; const r = new TreeNode(v[0]); const q = [r]; let i = 1, h = 0;
  while (h < q.length && i < v.length) { const n = q[h++];
    if (i < v.length && v[i] !== null) { n.left = new TreeNode(v[i]); q.push(n.left); } i++;
    if (i < v.length && v[i] !== null) { n.right = new TreeNode(v[i]); q.push(n.right); } i++; } return r; }
function __ser(x) {
  if (x instanceof ListNode) { const o = []; while (x) { o.push(x.val); x = x.next; } return o; }
  if (x instanceof TreeNode) { const o = [], q = [x]; let h = 0; while (h < q.length) { const n = q[h++]; if (!n) { o.push(null); continue; } o.push(n.val); q.push(n.left, n.right); }
    while (o.length && o[o.length - 1] === null) o.pop(); return o; }
  if (Array.isArray(x)) return x.map(__ser);
  if (typeof x === 'bigint') return Number(x);
  return x;
}
`;

function jsProgram(code, meta, cases) {
  return `${JS_PRELUDE}
function __conv(t, x) {
  if (x === null) return null;
  if (t.endsWith('[]')) return x.map(y => __conv(t.slice(0, -2), y));
  if (t.startsWith('list<')) return x.map(y => __conv(t.slice(5, -1), y));
  if (t === 'ListNode') return __mkList(x);
  if (t === 'TreeNode') return __mkTree(x);
  return x;
}
${code}

const __CASES = ${JSON.stringify(cases)};
const __TYPES = ${JSON.stringify(meta.params.map(p => p.type))};
for (const __args of __CASES) {
  const __a = __args.map((x, i) => __conv(__TYPES[i], x));
  const __r = ${meta.name}(...__a);
  console.log(JSON.stringify(__ser(__r)));
}
`;
}

// ── Java ── (inputs parsed at run time and converted by LeetCode's type names,
// the method found by name and called by reflection: no literal generation)
const JAVA_HELPERS = `
class ListNode { int val; ListNode next; ListNode() {} ListNode(int val) { this.val = val; } ListNode(int val, ListNode next) { this.val = val; this.next = next; } }
class TreeNode { int val; TreeNode left; TreeNode right; TreeNode() {} TreeNode(int val) { this.val = val; } TreeNode(int val, TreeNode left, TreeNode right) { this.val = val; this.left = left; this.right = right; } }
`;
const JAVA_MAIN = `
public class Main {
  static int p; static String s;
  static Object parse(String text) { s = text; p = 0; return val(); }
  static void ws() { while (p < s.length() && Character.isWhitespace(s.charAt(p))) p++; }
  static Object val() {
    ws(); char c = s.charAt(p);
    if (c == '[') { p++; java.util.List<Object> l = new java.util.ArrayList<>(); ws(); if (s.charAt(p) == ']') { p++; return l; }
      while (true) { l.add(val()); ws(); if (s.charAt(p) == ',') { p++; continue; } p++; return l; } }
    if (c == '"') { StringBuilder b = new StringBuilder(); p++;
      while (s.charAt(p) != '"') { char d = s.charAt(p++); if (d == '\\\\') { char e = s.charAt(p++);
        if (e == 'n') b.append('\\n'); else if (e == 't') b.append('\\t'); else if (e == 'u') { b.append((char) Integer.parseInt(s.substring(p, p + 4), 16)); p += 4; } else b.append(e); } else b.append(d); }
      p++; return b.toString(); }
    if (s.startsWith("true", p)) { p += 4; return Boolean.TRUE; }
    if (s.startsWith("false", p)) { p += 5; return Boolean.FALSE; }
    if (s.startsWith("null", p)) { p += 4; return null; }
    int q = p; while (p < s.length() && "+-0123456789.eE".indexOf(s.charAt(p)) >= 0) p++;
    String n = s.substring(q, p); return (n.contains(".") || n.contains("e") || n.contains("E")) ? (Object) Double.parseDouble(n) : (Object) Long.parseLong(n);
  }
  @SuppressWarnings("unchecked")
  static Object conv(Object v, String t) {
    if (t.startsWith("list<")) { String in = t.substring(5, t.length() - 1); java.util.List<Object> o = new java.util.ArrayList<>();
      for (Object x : (java.util.List<Object>) v) o.add(box(conv(x, in))); return o; }
    if (t.endsWith("[]")) { String in = t.substring(0, t.length() - 2); java.util.List<Object> l = (java.util.List<Object>) v;
      Object arr = java.lang.reflect.Array.newInstance(cls(in), l.size());
      for (int i = 0; i < l.size(); i++) java.lang.reflect.Array.set(arr, i, conv(l.get(i), in)); return arr; }
    switch (t) {
      case "integer": return (int) (long) (Long) v;
      case "long": return (long) (Long) v;
      case "double": return v instanceof Long ? (double) (long) (Long) v : (double) (Double) v;
      case "boolean": return v;
      case "string": return v;
      case "character": return ((String) v).charAt(0);
      case "ListNode": { ListNode d = new ListNode(), c = d; for (Object x : (java.util.List<Object>) v) { c.next = new ListNode((int) (long) (Long) x); c = c.next; } return d.next; }
      case "TreeNode": { java.util.List<Object> l = (java.util.List<Object>) v; if (l.isEmpty() || l.get(0) == null) return null;
        TreeNode r = new TreeNode((int) (long) (Long) l.get(0)); java.util.ArrayDeque<TreeNode> q = new java.util.ArrayDeque<>(); q.add(r); int i = 1;
        while (!q.isEmpty() && i < l.size()) { TreeNode n = q.poll();
          if (i < l.size() && l.get(i) != null) { n.left = new TreeNode((int) (long) (Long) l.get(i)); q.add(n.left); } i++;
          if (i < l.size() && l.get(i) != null) { n.right = new TreeNode((int) (long) (Long) l.get(i)); q.add(n.right); } i++; }
        return r; }
    }
    throw new RuntimeException("unsupported type " + t);
  }
  static Object box(Object o) { return o; }
  static Class<?> cls(String t) {
    if (t.endsWith("[]")) return java.lang.reflect.Array.newInstance(cls(t.substring(0, t.length() - 2)), 0).getClass();
    if (t.startsWith("list<")) return java.util.List.class;
    switch (t) { case "integer": return int.class; case "long": return long.class; case "double": return double.class; case "boolean": return boolean.class;
      case "string": return String.class; case "character": return char.class; case "ListNode": return ListNode.class; case "TreeNode": return TreeNode.class; }
    throw new RuntimeException("unsupported type " + t);
  }
  static String json(Object x) {
    if (x == null) return "null";
    if (x instanceof ListNode) { StringBuilder b = new StringBuilder("["); ListNode n = (ListNode) x; boolean f = true; while (n != null) { if (!f) b.append(','); f = false; b.append(n.val); n = n.next; } return b.append(']').toString(); }
    if (x instanceof TreeNode) { java.util.List<String> o = new java.util.ArrayList<>(); java.util.ArrayDeque<Object> q = new java.util.ArrayDeque<>(); java.util.List<TreeNode> lvl = new java.util.ArrayList<>(); lvl.add((TreeNode) x);
      java.util.LinkedList<TreeNode> qq = new java.util.LinkedList<>(); qq.add((TreeNode) x);
      while (!qq.isEmpty()) { TreeNode n = qq.poll(); if (n == null) { o.add("null"); continue; } o.add(String.valueOf(n.val)); qq.add(n.left); qq.add(n.right); }
      while (!o.isEmpty() && o.get(o.size() - 1).equals("null")) o.remove(o.size() - 1); return "[" + String.join(",", o) + "]"; }
    if (x.getClass().isArray()) { StringBuilder b = new StringBuilder("["); int n = java.lang.reflect.Array.getLength(x);
      for (int i = 0; i < n; i++) { if (i > 0) b.append(','); b.append(json(java.lang.reflect.Array.get(x, i))); } return b.append(']').toString(); }
    if (x instanceof java.util.Collection) { StringBuilder b = new StringBuilder("["); boolean f = true; for (Object y : (java.util.Collection<?>) x) { if (!f) b.append(','); f = false; b.append(json(y)); } return b.append(']').toString(); }
    if (x instanceof String || x instanceof Character) { String v = String.valueOf(x); StringBuilder b = new StringBuilder("\\"");
      for (char c : v.toCharArray()) { if (c == '"' || c == '\\\\') b.append('\\\\'); b.append(c); } return b.append('"').toString(); }
    if (x instanceof Double || x instanceof Float) { double d = ((Number) x).doubleValue(); return (d == Math.rint(d) && Math.abs(d) < 1e15) ? String.valueOf((long) d) : String.valueOf(d); }
    return String.valueOf(x);
  }
  public static void main(String[] argv) throws Throwable {
    String[] types = TYPES; String[][] cases = CASES;
    java.lang.reflect.Method m = null;
    for (java.lang.reflect.Method k : Solution.class.getDeclaredMethods()) if (k.getName().equals(NAME) && k.getParameterCount() == types.length) m = k;
    if (m == null) throw new RuntimeException("no method " + NAME + " with " + types.length + " parameters");
    m.setAccessible(true);
    for (String[] c : cases) {
      Object[] a = new Object[types.length];
      for (int i = 0; i < types.length; i++) a[i] = conv(parse(c[i]), types[i]);
      Object sol = Solution.class.getDeclaredConstructor().newInstance();
      try { System.out.println(json(m.invoke(sol, a))); } catch (java.lang.reflect.InvocationTargetException e) { throw e.getCause(); }
    }
  }
}
`;

function javaProgram(code, meta, cases) {
  // imports the translation brings go to the top of the file
  const imports = code.split('\n').filter(l => /^\s*import\s+[\w.*]+\s*;/.test(l));
  const body = code.split('\n').filter(l => !/^\s*import\s+[\w.*]+\s*;/.test(l)).join('\n').replace(/\bpublic\s+class\s+Solution\b/, 'class Solution');
  const lit = s => JSON.stringify(s);
  const main = JAVA_MAIN
    .replace('String[] types = TYPES;', `String[] types = { ${meta.params.map(p => lit(p.type)).join(', ')} };`)
    .replace('String[][] cases = CASES;', `String[][] cases = { ${cases.map(c => `{ ${c.map(v => lit(JSON.stringify(v))).join(', ')} }`).join(', ')} };`)
    .replaceAll('NAME', lit(meta.name));
  return `import java.util.*;\nimport java.util.function.*;\nimport java.util.stream.*;\n${imports.join('\n')}\n${JAVA_HELPERS}\n${body}\n${main}`;
}

// The test program for a language (exported for tests)
export function programFor(lang, code, meta, cases) {
  if (lang === 'python3') return pythonProgram(code, meta, cases);
  if (lang === 'javascript') return jsProgram(code, meta, cases);
  if (lang === 'java') return javaProgram(code, meta, cases);
  throw new Error(`no runner for ${lang}`);
}

// LeetCode's examples for one problem → { meta, cases, expected, mode, raw } or { skipped }
export async function exampleSetup(slug, { leetcode }) {
  const q = (await leetcode(`query q($s: String!) { question(titleSlug: $s) { content metaData exampleTestcaseList } }`, { s: slug })).question;
  if (!q?.metaData || !q.exampleTestcaseList?.length) return { skipped: 'no examples from LeetCode' };
  const meta = JSON.parse(q.metaData);
  if (!meta.name || !meta.params || !meta.return || meta.return.type === 'void') return { skipped: 'in-place or design problem' };
  if (meta.manual || meta.systemdesign || meta.classname) return { skipped: 'custom judge (graph, cycle or class input)' };
  for (const t of [meta.return.type, ...meta.params.map(p => p.type)]) if (!SUPPORTED.test(t)) return { skipped: `unsupported type ${t}` };
  let cases = q.exampleTestcaseList.map(c => c.split('\n').map(x => JSON.parse(x)));
  const stated = statementInputs(q.content, meta.params.map(p => p.name));
  if (stated?.length === cases.length && JSON.stringify(stated) !== JSON.stringify(cases)) cases = stated;
  const expected = expectedOutputs(q.content);
  if (expected.some(e => /,\s*[A-Za-z_]\w*\s*=/.test(e))) return { skipped: 'in-place: the expected output includes the changed input' };
  if (expected.length < cases.length) return { skipped: `${expected.length} expected outputs for ${cases.length} examples` };
  const statement = htmlToText(q.content);
  return { meta, cases, expected, statement, raw: q.exampleTestcaseList, mode: ANY_ORDER[slug] || (/in any order/i.test(statement) ? 'deep' : undefined) };
}

// Compare a program's output lines with the expected outputs (same rules as C++)
export function judge(setup, lines) {
  // an empty list or tree comes back as null/None; LeetCode writes it as []
  if (/^(ListNode|TreeNode)$/.test(setup.meta?.return?.type || '')) lines = lines.map(l => (l === 'null' ? '[]' : l));
  const failures = [];
  setup.cases.forEach((_, i) => {
    if (!sameAnswer(normalise(parse(lines[i]), setup.mode), normalise(parse(setup.expected[i]), setup.mode))) {
      failures.push({ input: setup.raw[i].replace(/\n/g, ', '), expected: setup.expected[i], got: lines[i] ?? '(nothing)' });
    }
  });
  if (failures.length && /return any|any of them|any valid|any such/i.test(setup.statement)) {
    return { ok: false, skipped: `several answers are valid; ${setup.cases.length - failures.length}/${setup.cases.length} match the statement's` };
  }
  return { ok: !failures.length, passed: setup.cases.length - failures.length, total: setup.cases.length, ...(failures.length ? { failures } : {}) };
}

const firstError = (e, re = /error|Error|Exception/, first = false) => {
  const lines = String(e.stderr || e.stdout || e.message).split('\n').filter(l => re.test(l));
  return (first ? lines[0] : lines.slice(-1)[0])?.trim().slice(0, 300) || String(e.message).slice(0, 200);
};

export async function runExamplesLang(slug, lang, code, { leetcode, setup = null, tools = toolPaths() } = {}) {
  leetcode ||= (await import('./prefill.mjs')).leetcode;
  let s = setup;
  try { s ||= await exampleSetup(slug, { leetcode }); } catch (e) { return { ok: false, skipped: e.message }; }
  if (s.skipped) return { ok: false, skipped: s.skipped };
  const dir = join(tmpdir(), 'leethint-lang', `${slug}-${lang}`);
  mkdirSync(dir, { recursive: true });
  const total = s.cases.length;
  const program = programFor(lang, code, s.meta, s.cases);
  try {
    let out;
    if (lang === 'python3') {
      writeFileSync(join(dir, 'sol.py'), program);
      out = execFileSync(tools.python3, ['sol.py'], { cwd: dir, timeout: 10000, stdio: 'pipe' });
    } else if (lang === 'javascript') {
      writeFileSync(join(dir, 'sol.js'), program);
      out = execFileSync(tools.node, ['sol.js'], { cwd: dir, timeout: 10000, stdio: 'pipe' });
    } else {
      if (!tools.javac) return { ok: false, skipped: 'no JDK installed' };
      writeFileSync(join(dir, 'Main.java'), program);
      try { execFileSync(tools.javac, ['-nowarn', '-encoding', 'UTF-8', 'Main.java'], { cwd: dir, timeout: 60000, stdio: 'pipe' }); }
      catch (e) { return { ok: false, passed: 0, total, failures: [{ error: 'compile: ' + firstError(e, /error:/, true).replace(/^.*?Main\.java:\d+:\s*/, '') }] }; }
      out = execFileSync(tools.java, ['-Xss64m', '-cp', '.', 'Main'], { cwd: dir, timeout: 10000, stdio: 'pipe' });
    }
    return judge(s, out.toString().trim().split('\n'));
  } catch (e) {
    if (e.signal === 'SIGTERM') return { ok: false, passed: 0, total, failures: [{ error: 'time limit (10 s)' }] };
    return { ok: false, passed: 0, total, failures: [{ error: `runtime error: ${firstError(e)}` }] };
  }
}
