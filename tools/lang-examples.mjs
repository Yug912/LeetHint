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
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const TOOLS_DIR = dirname(fileURLToPath(import.meta.url));
import { tmpdir } from 'node:os';
import { htmlToText } from '../shared/html-text.js';
import { ANY_ORDER, expectedOutputs, statementInputs, normalise, sameAnswer, preferStated } from './examples.mjs';

export const RUN_LANGS = ['python3', 'javascript', 'java', 'c'];   // what can be run
export const DEFAULT_LANGS = ['python3', 'javascript', 'java'];     // the main run; C runs as its own job (--langs c --state …)
const SUPPORTED = /^(integer|long|double|boolean|string|character|ListNode|TreeNode)(\[\])*$|^list<.+>$/;
const parse = s => { try { return JSON.parse(s); } catch { return s; } };

// Where the tools are (JDK from Homebrew: macOS's /usr/bin/java is only a stub)
export function toolPaths() {
  const jdk = ['/opt/homebrew/opt/openjdk/bin', '/usr/local/opt/openjdk/bin'].find(d => existsSync(join(d, 'javac'))) || '';
  return { python3: 'python3', node: process.execPath, cc: process.env.CC || 'clang', javac: jdk ? join(jdk, 'javac') : '', java: jdk ? join(jdk, 'java') : '' };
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
import builtins
pow = builtins.pow   # 'from math import *' hides the built-in 3-argument pow(a, b, mod) that LeetCode code uses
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

// ── C ── (LeetCode's C conventions: an array comes with <name>Size, a grid also
// with <name>ColSize; a returned array reports returnSize / returnColumnSizes.
// The parameters are read from LeetCode's own C starter code and filled by name.)
const C_PRELUDE = `#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdbool.h>
#include <limits.h>
#include <math.h>
#include <ctype.h>
#include <stdint.h>
#include "uthash.h"   /* LeetCode's C judge provides uthash (tools/c/uthash.h, BSD licence) */
struct ListNode { int val; struct ListNode *next; };
struct TreeNode { int val; struct TreeNode *left; struct TreeNode *right; };
static struct ListNode* __mkList(const int* v, int n) { struct ListNode d, *t = &d; d.next = NULL;
  for (int i = 0; i < n; i++) { t->next = calloc(1, sizeof(struct ListNode)); t = t->next; t->val = v[i]; } return d.next; }
#define __NUL INT_MIN
static struct TreeNode* __mkTree(const int* v, int n) { if (!n || v[0] == __NUL) return NULL;
  struct TreeNode** q = malloc(sizeof(void*) * (n + 1)); int h = 0, t = 0, i = 1;
  struct TreeNode* r = calloc(1, sizeof(struct TreeNode)); r->val = v[0]; q[t++] = r;
  while (h < t && i < n) { struct TreeNode* x = q[h++];
    if (i < n && v[i] != __NUL) { x->left = calloc(1, sizeof(struct TreeNode)); x->left->val = v[i]; q[t++] = x->left; } i++;
    if (i < n && v[i] != __NUL) { x->right = calloc(1, sizeof(struct TreeNode)); x->right->val = v[i]; q[t++] = x->right; } i++; }
  return r; }
static void __str(const char* s) { putchar('"'); for (; s && *s; s++) { if (*s == '"' || *s == '\\\\') putchar('\\\\'); putchar(*s); } putchar('"'); }
static void __list(struct ListNode* l) { putchar('['); for (int f = 1; l; l = l->next, f = 0) printf(f ? "%d" : ",%d", l->val); putchar(']'); }
static void __tree(struct TreeNode* t) { int cap = 1 << 16, h = 0, n = 0, last = 0; struct TreeNode** q = malloc(sizeof(void*) * cap); q[n++] = t;
  char* out = malloc(1 << 22); int len = 0; out[0] = 0;
  while (h < n) { struct TreeNode* x = q[h++]; if (len) out[len++] = ',';
    if (!x) { len += sprintf(out + len, "null"); continue; }
    len += sprintf(out + len, "%d", x->val); last = len;
    if (n + 2 >= cap) { cap *= 2; q = realloc(q, sizeof(void*) * cap); } q[n++] = x->left; q[n++] = x->right; }
  out[t ? last : 0] = 0; printf("[%s]", out); }
`;

// list<list<integer>> → integer[][] (innermost first)
export const cType = t => { let x = String(t); while (/list<[^<>]+>/.test(x)) x = x.replace(/list<([^<>]+)>/, '$1[]'); return x; };
const cEsc = v => JSON.stringify(String(v));
const cChar = v => `'${v === "'" || v === '\\' ? '\\' + v : v}'`;
function cScalar(t) { return { integer: 'int', long: 'long long', double: 'double', boolean: 'bool', character: 'char', string: 'char*' }[t]; }

// One argument → { decl, expr, size, col } (C declarations for case k, argument j)
function cArg(type, v, id) {
  const T = cType(type);
  if (T === 'ListNode') return { decl: `int ${id}_v[] = {${v.length ? v.join(',') : '0'}}; struct ListNode* ${id} = __mkList(${id}_v, ${v.length});`, expr: id };
  if (T === 'TreeNode') return { decl: `int ${id}_v[] = {${v.length ? v.map(x => (x === null ? '__NUL' : x)).join(',') : '0'}}; struct TreeNode* ${id} = __mkTree(${id}_v, ${v.length});`, expr: id };
  if (T === 'string') return { decl: `char ${id}[] = ${cEsc(v)};`, expr: id };
  if (cScalar(T)) return { decl: `${cScalar(T)} ${id} = ${T === 'boolean' ? (v ? 'true' : 'false') : T === 'character' ? cChar(v) : T === 'long' ? v + 'LL' : v};`, expr: id };
  if (T === 'ListNode[]') return { decl: v.map((l, i) => `int ${id}_${i}[] = {${l.length ? l.join(',') : '0'}};`).join(' ') + ` struct ListNode* ${id}[${Math.max(1, v.length)}] = {${v.map((l, i) => `__mkList(${id}_${i}, ${l.length})`).join(',') || 'NULL'}};`, expr: id, size: v.length };
  if (T === 'string[]') return { decl: `char* ${id}[${Math.max(1, v.length)}] = {${v.map(x => `strdup(${cEsc(x)})`).join(',') || 'NULL'}};`, expr: id, size: v.length };
  const m1 = T.match(/^(integer|long|double|boolean|character)\[\]$/);
  if (m1) {
    const ct = cScalar(m1[1]); const el = x => (m1[1] === 'boolean' ? (x ? 'true' : 'false') : m1[1] === 'character' ? cChar(x) : m1[1] === 'long' ? x + 'LL' : x);
    return { decl: `${ct} ${id}[${Math.max(1, v.length)}] = {${v.map(el).join(',') || '0'}};`, expr: id, size: v.length };
  }
  const m2 = T.match(/^(integer|long|double|boolean|character|string)\[\]\[\]$/);
  if (m2) {
    const ct = cScalar(m2[1]); const el = x => (m2[1] === 'boolean' ? (x ? 'true' : 'false') : m2[1] === 'character' ? cChar(x) : m2[1] === 'string' ? `strdup(${cEsc(x)})` : m2[1] === 'long' ? x + 'LL' : x);
    const rows = v.map((r, i) => `${ct} ${id}_${i}[${r.length + 1}] = {${[...r.map(el), m2[1] === 'string' ? 'NULL' : '0'].join(',')}};`).join(' ');
    return { decl: `${rows} ${ct}* ${id}[${Math.max(1, v.length)}] = {${v.map((_, i) => `${id}_${i}`).join(',') || 'NULL'}}; int ${id}_c[${Math.max(1, v.length)}] = {${v.map(r => r.length).join(',') || '0'}};`, expr: id, size: v.length, col: `${id}_c` };
  }
  throw new Error(`unsupported C type ${type}`);
}

// How to print the return value
function cPrint(type) {
  const T = cType(type);
  const scal = { integer: 'printf("%d", X)', long: 'printf("%lld", (long long)X)', double: 'printf("%.10g", X)', boolean: 'printf(X ? "true" : "false")', character: 'printf("\\"%c\\"", X)', string: '__str(X)' };
  if (scal[T]) return { code: scal[T].replace(/X/g, 'r') };
  if (T === 'ListNode') return { code: '__list(r)' };
  if (T === 'TreeNode') return { code: '__tree(r)' };
  // a list of trees / linked lists (struct TreeNode** r, *returnSize)
  if (T === 'TreeNode[]' || T === 'ListNode[]') return { code: `putchar('['); for (int i = 0; i < rs; i++) { if (i) putchar(','); ${T === 'TreeNode[]' ? '__tree' : '__list'}(r[i]); } putchar(']')`, rs: true };
  const m1 = T.match(/^(integer|long|double|boolean|character|string)\[\]$/);
  if (m1) return { code: `putchar('['); for (int i = 0; i < rs; i++) { if (i) putchar(','); ${scal[m1[1]].replace(/X/g, 'r[i]')}; } putchar(']')`, rs: true };
  const m2 = T.match(/^(integer|long|double|boolean|character|string)\[\]\[\]$/);
  if (m2) return { code: `putchar('['); for (int i = 0; i < rs; i++) { if (i) putchar(','); putchar('['); for (int j = 0; j < rcs[i]; j++) { if (j) putchar(','); ${scal[m2[1]].replace(/X/g, 'r[i][j]')}; } putchar(']'); } putchar(']')`, rs: true, rcs: true };
  throw new Error(`unsupported C return type ${type}`);
}

// The function's parameter names, from LeetCode's C starter code
export function cSignature(snippet, name) {
  const code = String(snippet || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const m = code.match(new RegExp(`([\\w\\s\\*]+?)\\b${name}\\s*\\(([^)]*)\\)`));
  if (!m) return null;
  return { ret: m[1].trim(), params: m[2].split(',').map(x => x.trim()).filter(Boolean).map(x => ({ decl: x, name: x.match(/(\w+)\s*$/)[1] })) };
}

function cProgram(code, meta, cases, snippet) {
  const sig = cSignature(snippet, meta.name);
  if (!sig) throw new Error('no C signature in the starter code');
  const pr = cPrint(meta.return.type);
  let body = '';
  cases.forEach((args, k) => {
    const a = meta.params.map((p, j) => cArg(p.type, args[j], `a${k}_${j}`));
    const byName = {};
    meta.params.forEach((p, j) => {
      byName[p.name] = a[j].expr;
      if (a[j].size !== undefined) byName[`${p.name}Size`] = String(a[j].size);
      if (a[j].col) byName[`${p.name}ColSize`] = a[j].col;
    });
    byName.returnSize = '&rs'; byName.returnColumnSizes = '&rcs';
    const call = sig.params.map(p => { if (!(p.name in byName)) throw new Error(`can't fill C parameter ${p.name}`); return byName[p.name]; });
    body += `  { ${a.map(x => x.decl).join(' ')} int rs = 0; int* rcs = NULL; (void)rs; (void)rcs;\n    ${sig.ret} r = ${meta.name}(${call.join(', ')}); ${pr.code}; putchar('\\n'); }\n`;
  });
  return `${C_PRELUDE}\n${code}\n\nint main(void) {\n${body}  return 0;\n}\n`;
}

// The test program for a language (exported for tests)
export function programFor(lang, code, meta, cases, snippet = '') {
  if (lang === 'c') return cProgram(code, meta, cases, snippet);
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
  if (typeof meta.name === 'string') meta.name = meta.name.trim();   // LeetCode sometimes lists "maximum69Number "
  if (!meta.name || !meta.params || !meta.return || meta.return.type === 'void') return { skipped: 'in-place or design problem' };
  if (meta.manual || meta.systemdesign || meta.classname) return { skipped: 'custom judge (graph, cycle or class input)' };
  for (const t of [meta.return.type, ...meta.params.map(p => p.type)]) if (!SUPPORTED.test(t)) return { skipped: `unsupported type ${t}` };
  let cases = q.exampleTestcaseList.map(c => c.split('\n').map(x => JSON.parse(x)));
  const stated = statementInputs(q.content, meta.params.map(p => p.name));
  if (preferStated(stated, cases)) cases = stated;
  const expected = expectedOutputs(q.content);
  if (expected.some(e => /,\s*[A-Za-z_]\w*\s*=/.test(e))) return { skipped: 'in-place: the expected output includes the changed input' };
  if (expected.length < cases.length) return { skipped: `${expected.length} expected outputs for ${cases.length} examples` };
  const statement = htmlToText(q.content);
  return { meta, cases, expected, statement, raw: q.exampleTestcaseList, mode: ANY_ORDER[slug] || (/in any order/i.test(statement) ? 'deep' : undefined) };
}

// An empty linked list or tree comes back as null/None — also inside a list
// (ListNode[], list<TreeNode>); LeetCode writes it as []
export function emptyNodes(v, t) {
  if (/^(ListNode|TreeNode)$/.test(t)) return v === null ? [] : v;
  if (!Array.isArray(v)) return v;
  if (t.endsWith('[]')) return v.map(x => emptyNodes(x, t.slice(0, -2)));
  if (t.startsWith('list<')) return v.map(x => emptyNodes(x, t.slice(5, -1)));
  return v;
}

// Compare a program's output lines with the expected outputs (same rules as C++)
export function judge(setup, lines) {
  const type = setup.meta?.return?.type || '';
  const failures = [];
  setup.cases.forEach((_, i) => {
    if (!sameAnswer(normalise(emptyNodes(parse(lines[i]), type), setup.mode), normalise(parse(setup.expected[i]), setup.mode))) {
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

export async function runExamplesLang(slug, lang, code, { leetcode, setup = null, tools = toolPaths(), snippet = '' } = {}) {
  leetcode ||= (await import('./prefill.mjs')).leetcode;
  let s = setup;
  try { s ||= await exampleSetup(slug, { leetcode }); } catch (e) { return { ok: false, skipped: e.message }; }
  if (s.skipped) return { ok: false, skipped: s.skipped };
  const dir = join(tmpdir(), 'leethint-lang', `${slug}-${lang}`);
  mkdirSync(dir, { recursive: true });
  const total = s.cases.length;
  let program;
  try { program = programFor(lang, code, s.meta, s.cases, snippet); }
  catch (e) { return { ok: false, skipped: e.message }; }
  try {
    let out;
    if (lang === 'c') {
      writeFileSync(join(dir, 'sol.c'), program);
      try { execFileSync(tools.cc, ['-std=gnu11', '-O1', '-w', '-I', join(TOOLS_DIR, 'c'), 'sol.c', '-o', 'sol', '-lm'], { cwd: dir, timeout: 60000, stdio: 'pipe' }); }
      catch (e) { return { ok: false, passed: 0, total, failures: [{ error: 'compile: ' + firstError(e, /error:/, true).replace(/^.*?sol\.c:\d+:\d+:\s*/, '') }] }; }
      out = execFileSync(join(dir, 'sol'), [], { cwd: dir, timeout: 10000, stdio: 'pipe' });
    } else if (lang === 'python3') {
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
