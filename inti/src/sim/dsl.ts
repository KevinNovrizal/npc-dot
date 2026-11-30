import type { Rng } from './rng';

/**
 * IntiScript v2 — the language Inti writes its own mind in.
 *
 *   ATUR penasaran = 1.4                      (tune its own learning / drive system)
 *   KONSEP lapar_berat = kenyang < 20 DAN buah < 2   (invent a named idea)
 *   RUTIN panen = kumpul buah, simpan, tanam   (invent a new verb from known ones)
 *   JIKA lapar_berat ATAU BUKAN malam MAKA panen
 *
 * Expressions are full trees (+ - * < > DAN ATAU BUKAN, parentheses). Names resolve to built-in
 * senses, to concepts Inti invented, or to the count of any item it has discovered, so the
 * vocabulary grows with what it finds. Everything is interpreted, never executed as host code.
 */
export const SENSORS = [
  'kenyang', 'tenaga', 'kayu', 'batu', 'serat', 'buah', 'liat', 'kristal',
  'jam', 'malam', 'ilmu', 'klon', 'barang', 'penemuan', 'hari', 'terang', 'hewan', 'ternak', 'warga', 'daging', 'senjata',
  'teman', 'musuh', 'dekat', 'marah', 'senang', 'takut', 'bosan', 'paham', 'dendam',
] as const;
export type Sensor = (typeof SENSORS)[number];
export const SENSOR_RANGE: Record<string, [number, number]> = {
  kenyang: [0, 100], tenaga: [0, 100], kayu: [0, 20], batu: [0, 20], serat: [0, 12], buah: [0, 12], liat: [0, 10],
  kristal: [0, 6], jam: [0, 23], malam: [0, 1], ilmu: [0, 120], klon: [0, 4], barang: [0, 40], penemuan: [0, 40],
  hari: [1, 30], terang: [0, 1], hewan: [0, 20], ternak: [0, 12], warga: [0, 3], daging: [0, 12], senjata: [0, 8],
  teman: [0, 6], musuh: [0, 6], dekat: [0, 30], marah: [0, 10], senang: [0, 10], takut: [0, 10], bosan: [0, 10], paham: [0, 10], dendam: [0, 10],
};

export const ACTIONS = [
  'makan', 'tidur', 'jelajah', 'kumpul pohon', 'kumpul batu', 'kumpul serat', 'kumpul buah',
  'kumpul liat', 'kumpul kristal', 'eksperimen', 'buat', 'bangun', 'simpan', 'tanam', 'baca', 'pasang',
  'buru', 'jinakkan', 'ternak',
  'bicara', 'bantu', 'curi', 'serang', 'bajak', 'rekrut',
] as const;
export const SOCIAL_ACTS = ['bicara', 'bantu', 'curi', 'serang', 'bajak', 'rekrut'] as const;
export type ActName = (typeof ACTIONS)[number];

/** Parameters of Inti's own decision system. Changing them changes how it thinks. */
export const PARAMS: Record<string, { lo: number; hi: number; def: number; label: string }> = {
  penasaran: { lo: 0, hi: 3, def: 0.8, label: 'bobot rasa ingin tahu' },
  belajar: { lo: 0.03, hi: 0.6, def: 0.12, label: 'kecepatan belajar' },
  acak: { lo: 0, hi: 0.4, def: 0.1, label: 'peluang mencoba hal acak' },
  pengalaman: { lo: 0, hi: 2, def: 0.6, label: 'bobot pengalaman (nilai Q)' },
  w_makan: { lo: 0, hi: 3, def: 1, label: 'dorongan makan' },
  w_tidur: { lo: 0, hi: 3, def: 1, label: 'dorongan tidur' },
  w_bangun: { lo: 0, hi: 3, def: 1, label: 'dorongan membangun' },
  w_kumpul: { lo: 0, hi: 3, def: 1, label: 'dorongan mengumpulkan' },
  w_ilmu: { lo: 0, hi: 3, def: 1, label: 'dorongan meneliti' },
  w_jelajah: { lo: 0, hi: 3, def: 1, label: 'dorongan menjelajah' },
  w_cipta: { lo: 0, hi: 3, def: 1, label: 'dorongan mencipta & memasang' },
  w_buru: { lo: 0, hi: 3, def: 1, label: 'dorongan berburu' },
  w_ternak: { lo: 0, hi: 3, def: 1, label: 'dorongan beternak' },
  berani: { lo: 0, hi: 1, def: 0.4, label: 'keberanian melawan hewan ganas' },
  w_sosial: { lo: 0, hi: 3, def: 1, label: 'dorongan bergaul & menolong' },
  w_jahat: { lo: 0, hi: 3, def: 0.5, label: 'dorongan mencuri, menyerang & membajak' },
};
export const defaultParams = () => Object.fromEntries(Object.entries(PARAMS).map(([k, v]) => [k, v.def]));

export type Expr =
  | { k: 'num'; v: number }
  | { k: 'var'; name: string }
  | { k: 'bin'; op: '+' | '-' | '*'; a: Expr; b: Expr }
  | { k: 'cmp'; op: '<' | '>'; a: Expr; b: Expr }
  | { k: 'and' | 'or'; a: Expr; b: Expr }
  | { k: 'not'; a: Expr }
  | { k: 'true' };

/** `by` marks a rule planted by another Inti (a hijack); the owner may never notice it. */
export interface Rule { when: Expr; act: string; by?: number }
export interface Concept { name: string; expr: Expr }
export interface Routine { name: string; steps: ActName[] }
export interface Program {
  version: number; rules: Rule[]; concepts: Concept[]; routines: Routine[]; params: Record<string, number>;
  fitness: number; runs: number; author: string;
}

export const emptyProgram = (): Program => ({ version: 1, rules: [], concepts: [], routines: [], params: defaultParams(), fitness: 0, runs: 0, author: 'naluri' });
export const cloneProgram = (p: Program): Program => JSON.parse(JSON.stringify(p));

// ───────────────────────── printing
const PREC: Record<string, number> = { or: 1, and: 2, not: 3, cmp: 4, '+': 5, '-': 5, '*': 6 };
function prec(e: Expr): number {
  if (e.k === 'bin') return PREC[e.op];
  if (e.k === 'or' || e.k === 'and' || e.k === 'not' || e.k === 'cmp') return PREC[e.k];
  return 9;
}
export function printExpr(e: Expr, parent = 0): string {
  let out: string;
  switch (e.k) {
    case 'num': out = String(Math.round(e.v * 100) / 100); break;
    case 'var': out = e.name; break;
    case 'true': out = 'selalu'; break;
    case 'not': out = `BUKAN ${printExpr(e.a, PREC.not)}`; break;
    case 'and': out = `${printExpr(e.a, PREC.and)} DAN ${printExpr(e.b, PREC.and + 0.5)}`; break;
    case 'or': out = `${printExpr(e.a, PREC.or)} ATAU ${printExpr(e.b, PREC.or + 0.5)}`; break;
    case 'cmp': out = `${printExpr(e.a, PREC.cmp + 0.5)} ${e.op} ${printExpr(e.b, PREC.cmp + 0.5)}`; break;
    case 'bin': out = `${printExpr(e.a, PREC[e.op])} ${e.op} ${printExpr(e.b, PREC[e.op] + 0.5)}`; break;
  }
  return prec(e) < parent ? `(${out})` : out;
}
export const printRule = (r: Rule) => `JIKA ${printExpr(r.when)} MAKA ${r.act}`;
export function printProgram(p: Program, withParams = true): string {
  const lines: string[] = [];
  if (withParams) for (const [k, v] of Object.entries(p.params)) if (Math.abs(v - (PARAMS[k]?.def ?? v)) > 1e-6) lines.push(`ATUR ${k} = ${Math.round(v * 100) / 100}`);
  for (const c of p.concepts) lines.push(`KONSEP ${c.name} = ${printExpr(c.expr)}`);
  for (const r of p.routines) lines.push(`RUTIN ${r.name} = ${r.steps.join(', ')}`);
  for (const r of p.rules) lines.push(printRule(r));
  return lines.join('\n');
}

// ───────────────────────── parsing
type Tok = { t: 'num' | 'id' | 'op' | 'kw'; v: string };
const KW = new Set(['DAN', 'ATAU', 'BUKAN', 'SELALU']);
function lex(src: string): Tok[] {
  const out: Tok[] = [];
  const re = /\s*(?:(\d+(?:\.\d+)?)|([A-Za-z_][A-Za-z0-9_.]*)|([<>+\-*()]))/y;
  let i = 0;
  while (i < src.length) {
    if (/^\s*$/.test(src.slice(i))) break;
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) throw new Error(`tidak paham "${src.slice(i).trim().slice(0, 12)}"`);
    i = re.lastIndex;
    if (m[1]) out.push({ t: 'num', v: m[1] });
    else if (m[2]) out.push(KW.has(m[2].toUpperCase()) ? { t: 'kw', v: m[2].toUpperCase() } : { t: 'id', v: m[2].toLowerCase() });
    else out.push({ t: 'op', v: m[3] });
  }
  return out;
}
export function parseExpr(src: string): Expr {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const eat = (v?: string) => { const t = toks[p++]; if (!t || (v && t.v !== v)) throw new Error(`diharapkan "${v ?? 'nilai'}"`); return t; };
  const or = (): Expr => { let a = and(); while (peek()?.v === 'ATAU') { p++; a = { k: 'or', a, b: and() }; } return a; };
  const and = (): Expr => { let a = not(); while (peek()?.v === 'DAN') { p++; a = { k: 'and', a, b: not() }; } return a; };
  const not = (): Expr => { if (peek()?.v === 'BUKAN') { p++; return { k: 'not', a: not() }; } return cmp(); };
  const cmp = (): Expr => { const a = add(); const t = peek(); if (t && (t.v === '<' || t.v === '>')) { p++; return { k: 'cmp', op: t.v, a, b: add() }; } return a; };
  const add = (): Expr => { let a = mul(); while (peek() && (peek().v === '+' || peek().v === '-')) { const op = eat().v as '+' | '-'; a = { k: 'bin', op, a, b: mul() }; } return a; };
  const mul = (): Expr => { let a = atom(); while (peek()?.v === '*') { p++; a = { k: 'bin', op: '*', a, b: atom() }; } return a; };
  const atom = (): Expr => {
    const t = eat();
    if (t.t === 'num') return { k: 'num', v: Number(t.v) };
    if (t.t === 'id') return { k: 'var', name: t.v };
    if (t.v === 'SELALU') return { k: 'true' };
    if (t.v === '(') { const e = or(); eat(')'); return e; }
    if (t.v === '-') { const e = atom(); return { k: 'bin', op: '-', a: { k: 'num', v: 0 }, b: e }; }
    throw new Error(`tidak terduga "${t.v}"`);
  };
  const e = or();
  if (p < toks.length) throw new Error(`sisa "${toks[p].v}"`);
  return e;
}

export function parseProgram(text: string): { prog: Program; errors: string[] } {
  const prog = emptyProgram();
  prog.author = 'kamu';
  const errors: string[] = [];
  text.split('\n').forEach((raw, ln) => {
    const line = raw.trim().replace(/\s+/g, ' ');
    if (!line || line.startsWith('#') || line.startsWith('//')) return;
    const L = `baris ${ln + 1}`;
    try {
      let m: RegExpExecArray | null;
      if ((m = /^ATUR ([a-z_]+) ?= ?(-?\d+(?:\.\d+)?)$/i.exec(line))) {
        const k = m[1].toLowerCase();
        if (!PARAMS[k]) throw new Error(`parameter "${k}" tidak ada`);
        prog.params[k] = Math.max(PARAMS[k].lo, Math.min(PARAMS[k].hi, Number(m[2])));
      } else if ((m = /^KONSEP ([a-z_][a-z0-9_]*) ?= ?(.+)$/i.exec(line))) {
        prog.concepts.push({ name: m[1].toLowerCase(), expr: parseExpr(m[2]) });
      } else if ((m = /^RUTIN ([a-z_][a-z0-9_]*) ?= ?(.+)$/i.exec(line))) {
        const steps = m[2].split(',').map((x) => x.trim().toLowerCase()) as ActName[];
        const bad = steps.find((x) => !ACTIONS.includes(x));
        if (bad) throw new Error(`aksi "${bad}" tidak dikenal`);
        prog.routines.push({ name: m[1].toLowerCase(), steps: steps.slice(0, 5) });
      } else if ((m = /^JIKA (.+) MAKA (.+)$/i.exec(line))) {
        const act = m[2].trim().toLowerCase();
        if (!ACTIONS.includes(act as ActName) && !prog.routines.some((r) => r.name === act)) throw new Error(`aksi "${m[2]}" tidak dikenal (tulis RUTIN dulu)`);
        prog.rules.push({ when: parseExpr(m[1]), act });
      } else throw new Error('awali dengan JIKA, KONSEP, RUTIN, atau ATUR');
    } catch (e) {
      errors.push(`${L}: ${(e as Error).message}`);
    }
  });
  if (prog.rules.length > 16) errors.push('maksimal 16 aturan');
  return { prog, errors };
}

// ───────────────────────── evaluation
export type Env = (name: string) => number;
export function makeEnv(p: Program, base: (name: string) => number): Env {
  const cache = new Map<string, number>();
  const depth = { n: 0 };
  const env: Env = (name) => {
    if (cache.has(name)) return cache.get(name)!;
    const c = p.concepts.find((x) => x.name === name);
    let v: number;
    if (c && depth.n < 8) { depth.n++; v = evalExpr(c.expr, env); depth.n--; } else v = base(name);
    cache.set(name, v);
    return v;
  };
  return env;
}
export function evalExpr(e: Expr, env: Env): number {
  switch (e.k) {
    case 'num': return e.v;
    case 'var': return env(e.name);
    case 'true': return 1;
    case 'not': return evalExpr(e.a, env) > 0 ? 0 : 1;
    case 'and': return evalExpr(e.a, env) > 0 && evalExpr(e.b, env) > 0 ? 1 : 0;
    case 'or': return evalExpr(e.a, env) > 0 || evalExpr(e.b, env) > 0 ? 1 : 0;
    case 'cmp': { const a = evalExpr(e.a, env), b = evalExpr(e.b, env); return (e.op === '<' ? a < b : a > b) ? 1 : 0; }
    case 'bin': { const a = evalExpr(e.a, env), b = evalExpr(e.b, env); return e.op === '+' ? a + b : e.op === '-' ? a - b : a * b; }
  }
}

// ───────────────────────── evolution (genetic programming)
export interface Hints { insights: Rule[]; sequences: ActName[][]; vocab: string[] }

const size = (e: Expr): number => (e.k === 'num' || e.k === 'var' || e.k === 'true' ? 1 : e.k === 'not' ? 1 + size(e.a) : 1 + size(e.a) + size(e.b));
const depthOf = (e: Expr): number => (e.k === 'num' || e.k === 'var' || e.k === 'true' ? 1 : e.k === 'not' ? 1 + depthOf(e.a) : 1 + Math.max(depthOf(e.a), depthOf(e.b)));
function nodes(e: Expr, out: Expr[] = []): Expr[] {
  out.push(e);
  if (e.k === 'not') nodes(e.a, out);
  else if ('a' in e && 'b' in e) { nodes(e.a, out); nodes(e.b, out); }
  return out;
}
function replaceNode(root: Expr, target: Expr, repl: Expr): Expr {
  if (root === target) return repl;
  if (root.k === 'not') return { ...root, a: replaceNode(root.a, target, repl) };
  if ('a' in root && 'b' in root) return { ...root, a: replaceNode(root.a, target, repl), b: replaceNode(root.b, target, repl) } as Expr;
  return root;
}
const rangeOf = (name: string): [number, number] => SENSOR_RANGE[name] ?? [0, 10];

function randCmp(rng: Rng, vocab: string[]): Expr {
  const name = rng.pick(vocab);
  const [lo, hi] = rangeOf(name);
  let left: Expr = { k: 'var', name };
  if (rng.chance(0.2)) { const o = rng.pick(vocab); left = { k: 'bin', op: rng.pick(['+', '-'] as const), a: left, b: { k: 'var', name: o } }; }
  return { k: 'cmp', op: rng.chance(0.5) ? '<' : '>', a: left, b: { k: 'num', v: Math.round(lo + rng.next() * (hi - lo)) } };
}
export function randCond(rng: Rng, vocab: string[]): Expr {
  const a = randCmp(rng, vocab);
  if (rng.chance(0.3)) return { k: rng.chance(0.7) ? 'and' : 'or', a, b: randCmp(rng, vocab) };
  return a;
}

const SYL = ['ka', 'ri', 'mo', 'lu', 'sa', 'te', 'no', 'vi', 'ra', 'ze', 'pu', 'ki', 'la', 'do', 'me', 'ta', 'gu', 'si'];
function inventName(rng: Rng, prefix: string, taken: Set<string>): string {
  for (;;) {
    const n = `${prefix}_${rng.pick(SYL)}${rng.pick(SYL)}`;
    if (!taken.has(n)) return n;
  }
}
function conceptName(e: Expr, rng: Rng, taken: Set<string>): string {
  if (e.k === 'cmp' && e.a.k === 'var' && e.b.k === 'num') {
    const n = `${e.a.name}_${e.op === '<' ? 'rendah' : 'tinggi'}`;
    if (!taken.has(n)) return n;
  }
  return inventName(rng, 'ide', taken);
}

/** Produce one candidate mind from a champion. Returns a human explanation of what changed. */
export function mutate(p: Program, rng: Rng, hints: Hints): { prog: Program; why: string } {
  const q = cloneProgram(p);
  q.fitness = 0; q.runs = 0; q.author = 'Inti';
  const vocab = [...SENSORS, ...q.concepts.map((c) => c.name), ...hints.vocab];
  const acts: string[] = [...ACTIONS, ...q.routines.map((r) => r.name)];
  const names = new Set([...q.concepts.map((c) => c.name), ...q.routines.map((r) => r.name)]);
  const ops = ['point', 'point', 'subtree', 'wrap', 'act', 'add', 'add', 'remove', 'swap', 'param', 'param', 'concept', 'routine', 'simplify'];
  for (let attempt = 0; attempt < 10; attempt++) {
    const op = rng.pick(ops);
    const r = q.rules.length ? rng.pick(q.rules) : null;
    if (op === 'point' && r) {
      const ns = nodes(r.when).filter((n) => n.k === 'num' || n.k === 'var' || n.k === 'cmp' || n.k === 'bin');
      if (!ns.length) continue;
      const n = rng.pick(ns);
      let repl: Expr;
      if (n.k === 'num') repl = { k: 'num', v: Math.round(n.v + (rng.next() - 0.5) * Math.max(4, Math.abs(n.v) * 0.5)) };
      else if (n.k === 'var') repl = { k: 'var', name: rng.pick(vocab) };
      else if (n.k === 'cmp') repl = { ...n, op: n.op === '<' ? '>' : '<' };
      else repl = { ...n, op: rng.pick(['+', '-', '*'] as const) } as Expr;
      r.when = replaceNode(r.when, n, repl);
      return { prog: q, why: `mengubah: ${printRule(r)}` };
    }
    if (op === 'subtree' && r) {
      const n = rng.pick(nodes(r.when));
      r.when = replaceNode(r.when, n, randCond(rng, vocab));
      if (depthOf(r.when) > 6) continue;
      return { prog: q, why: `mengganti sebagian syarat: ${printRule(r)}` };
    }
    if (op === 'wrap' && r && size(r.when) < 14) {
      const k = rng.pick(['and', 'and', 'or', 'not'] as const);
      r.when = k === 'not' ? { k: 'not', a: r.when } : { k, a: r.when, b: randCmp(rng, vocab) };
      return { prog: q, why: `memperluas syarat: ${printRule(r)}` };
    }
    if (op === 'act' && r) { r.act = rng.pick(acts); return { prog: q, why: `mengganti aksi: ${printRule(r)}` }; }
    if (op === 'add' && q.rules.length < 14) {
      let nr: Rule;
      let why: string;
      if (hints.insights.length && rng.chance(0.6)) {
        nr = JSON.parse(JSON.stringify(rng.pick(hints.insights)));
        why = 'menulis aturan dari pengalaman';
      } else { nr = { when: randCond(rng, vocab), act: rng.pick(acts) }; why = 'mencoba ide baru'; }
      if (q.rules.some((x) => printRule(x) === printRule(nr))) continue;
      q.rules.splice(rng.int(q.rules.length + 1), 0, nr);
      return { prog: q, why: `${why}: ${printRule(nr)}` };
    }
    if (op === 'remove' && q.rules.length > 1) {
      const i = rng.int(q.rules.length);
      const [gone] = q.rules.splice(i, 1);
      return { prog: q, why: `menghapus: ${printRule(gone)}` };
    }
    if (op === 'swap' && q.rules.length > 1) {
      const i = rng.int(q.rules.length - 1);
      [q.rules[i], q.rules[i + 1]] = [q.rules[i + 1], q.rules[i]];
      return { prog: q, why: `mengubah prioritas: ${q.rules[i].act} sebelum ${q.rules[i + 1].act}` };
    }
    if (op === 'param') {
      const k = rng.pick(Object.keys(PARAMS));
      const P = PARAMS[k];
      const old = q.params[k] ?? P.def;
      const nv = Math.max(P.lo, Math.min(P.hi, old * (rng.chance(0.5) ? 1.25 : 0.8) + (rng.next() - 0.5) * (P.hi - P.lo) * 0.05));
      q.params[k] = Math.round(nv * 100) / 100;
      return { prog: q, why: `mengubah cara berpikirnya: ${P.label} ${old.toFixed(2)} → ${q.params[k].toFixed(2)}` };
    }
    if (op === 'concept' && r && q.concepts.length < 8) {
      const cands = nodes(r.when).filter((n) => (n.k === 'cmp' || n.k === 'and' || n.k === 'or') && size(n) >= 3);
      if (!cands.length) continue;
      const n = rng.pick(cands);
      const name = conceptName(n, rng, names);
      q.concepts.push({ name, expr: n });
      for (const rr of q.rules) rr.when = replaceAll(rr.when, n, { k: 'var', name });
      return { prog: q, why: `menciptakan konsep baru "${name}" = ${printExpr(n)}` };
    }
    if (op === 'routine' && q.routines.length < 6 && hints.sequences.length) {
      const steps = rng.pick(hints.sequences);
      if (q.routines.some((x) => x.steps.join() === steps.join())) continue;
      const name = inventName(rng, 'rutin', names);
      q.routines.push({ name, steps: [...steps] });
      const when = hints.insights.length && rng.chance(0.5) ? JSON.parse(JSON.stringify(rng.pick(hints.insights).when)) : randCond(rng, vocab);
      q.rules.splice(rng.int(q.rules.length + 1), 0, { when, act: name });
      return { prog: q, why: `menciptakan kebiasaan baru "${name}" = ${steps.join(' → ')}` };
    }
    if (op === 'simplify') {
      const used = new Set<string>();
      const scan = (e: Expr) => nodes(e).forEach((n) => { if (n.k === 'var') used.add(n.name); });
      q.rules.forEach((x) => { scan(x.when); used.add(x.act); });
      q.concepts.forEach((c) => scan(c.expr));
      const before = q.concepts.length + q.routines.length;
      q.concepts = q.concepts.filter((c) => used.has(c.name));
      q.routines = q.routines.filter((x) => used.has(x.name));
      if (q.concepts.length + q.routines.length === before) continue;
      return { prog: q, why: 'merapikan kode: membuang konsep/kebiasaan yang tidak terpakai' };
    }
  }
  return { prog: q, why: 'menguji ulang kode yang sama' };
}

function replaceAll(root: Expr, target: Expr, repl: Expr): Expr {
  const key = JSON.stringify(target);
  const go = (e: Expr): Expr => {
    if (JSON.stringify(e) === key) return repl;
    if (e.k === 'not') return { ...e, a: go(e.a) };
    if ('a' in e && 'b' in e) return { ...e, a: go(e.a), b: go(e.b) } as Expr;
    return e;
  };
  return go(root);
}

/** Combine two minds (used when a clone and the core merge). */
export function crossover(a: Program, b: Program, rng: Rng): Program {
  const c = cloneProgram(a);
  const fromB = b.rules.filter(() => rng.chance(0.5));
  for (const r of fromB) if (!c.rules.some((x) => printRule(x) === printRule(r)) && c.rules.length < 14) c.rules.splice(rng.int(c.rules.length + 1), 0, JSON.parse(JSON.stringify(r)));
  for (const k of b.concepts) if (!c.concepts.some((x) => x.name === k.name)) c.concepts.push(JSON.parse(JSON.stringify(k)));
  for (const k of b.routines) if (!c.routines.some((x) => x.name === k.name)) c.routines.push(JSON.parse(JSON.stringify(k)));
  for (const k of Object.keys(c.params)) if (rng.chance(0.5)) c.params[k] = b.params[k] ?? c.params[k];
  c.fitness = 0; c.runs = 0; c.author = 'gabungan';
  return c;
}
