import type { Rng } from './rng';
import { PARAMS } from './dsl';

/**
 * The social layer: many Inti, each with its own personality, moods, relationships, self-chosen
 * goals and its own invented language.
 *
 * What is designed here are only the *mechanisms*: how a trait nudges a drive, how a word is
 * strengthened when a listener understands it (a "naming game"), how a goal is scored. What each
 * Inti becomes, which words it ends up sharing with whom, which goals it comes to enjoy, and who
 * it trusts or hates are not written anywhere: they come out of what happens to it.
 */

// ───────────────────────── personality
export const PSY_KEYS = ['ramah', 'berani', 'rakus', 'penasaran', 'setia', 'licik', 'sabar', 'ambisi', 'emosi'] as const;
export type PsyKey = (typeof PSY_KEYS)[number];
export type Psy = Record<PsyKey, number>;
export const PSY_LABEL: Record<PsyKey, [string, string]> = {
  ramah: ['dingin', 'ramah'], berani: ['penakut', 'berani'], rakus: ['murah hati', 'rakus'], penasaran: ['puas diri', 'penasaran'],
  setia: ['plin-plan', 'setia'], licik: ['jujur', 'licik'], sabar: ['pemarah', 'sabar'], ambisi: ['santai', 'ambisius'], emosi: ['tenang', 'emosional'],
};
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function randomPsy(rng: Rng): Psy {
  const p = {} as Psy;
  // a few strong traits and many middling ones, so every Inti is recognisably different
  for (const k of PSY_KEYS) p[k] = clamp01(rng.next() < 0.35 ? (rng.chance(0.5) ? 0.08 + rng.next() * 0.22 : 0.7 + rng.next() * 0.25) : 0.3 + rng.next() * 0.4);
  return p;
}
export function mutatePsy(src: Psy, rng: Rng, amt = 0.18): Psy {
  const p = { ...src };
  for (const k of PSY_KEYS) p[k] = clamp01(p[k] + (rng.next() - 0.5) * 2 * amt);
  return p;
}
/** Experience slowly reshapes character. */
export function drift(soul: Soul, k: PsyKey, d: number) { soul.psy[k] = clamp01(soul.psy[k] + d); }

/** Two strongest traits, as a nickname ("si Licik yang Penasaran"). */
export function titleOf(p: Psy): string {
  const ranked = PSY_KEYS.map((k) => ({ k, d: Math.abs(p[k] - 0.5), hi: p[k] >= 0.5 })).sort((a, b) => b.d - a.d);
  const w = (x: typeof ranked[0]) => PSY_LABEL[x.k][x.hi ? 1 : 0];
  return `si ${cap(w(ranked[0]))} yang ${cap(w(ranked[1]))}`;
}
const cap = (x: string) => x[0].toUpperCase() + x.slice(1);

/** How a personality first sets up the thinking machinery. The program can later rewrite all of it. */
export function paramsFromPsy(p: Psy): Record<string, number> {
  const raw: Record<string, number> = {
    penasaran: 0.3 + p.penasaran * 1.8, belajar: 0.06 + p.penasaran * 0.18, acak: 0.03 + (1 - p.sabar) * 0.2, pengalaman: 0.3 + p.sabar * 0.8,
    w_makan: 0.8 + p.rakus * 0.5, w_tidur: 0.7 + p.sabar * 0.5, w_bangun: 0.5 + p.setia * 0.9, w_kumpul: 0.5 + p.rakus * 0.9,
    w_ilmu: 0.4 + p.penasaran * 1.1, w_jelajah: 0.4 + p.penasaran * 0.6 + p.berani * 0.5, w_cipta: 0.5 + p.ambisi * 0.9,
    w_buru: 0.3 + p.berani * 1.1, w_ternak: 0.4 + p.sabar * 0.8, berani: p.berani,
    w_sosial: 0.3 + p.ramah * 1.4, w_jahat: 0.1 + (p.licik * 0.7 + p.ambisi * 0.5 + (1 - p.ramah) * 0.4) * 1.1,
  };
  for (const k of Object.keys(raw)) { const P = PARAMS[k]; if (P) raw[k] = Math.round(Math.max(P.lo, Math.min(P.hi, raw[k])) * 100) / 100; }
  return raw;
}

// ───────────────────────── feelings and relationships
export interface Mood { senang: number; marah: number; takut: number; bosan: number }
/** `salah` is guilt: how much this Inti knows it wronged the other. */
export interface Rel { suka: number; percaya: number; dendam: number; kenal: number; salah: number; last: string; day: number }
export const newRel = (): Rel => ({ suka: 0, percaya: 0.3, dendam: 0, kenal: 0, salah: 0, last: '', day: 0 });
export function feel(m: Mood, k: keyof Mood, d: number) { m[k] = clamp01(m[k] + d); }
/** Relationship change, scaled by the listener's own temperament. */
export function relAdd(soul: Soul, id: number, d: Partial<Omit<Rel, 'last' | 'day' | 'kenal'>>, note: string, day: number) {
  const r = (soul.rel[id] ??= newRel());
  if (d.suka) r.suka = Math.max(-1, Math.min(1, r.suka + d.suka));
  if (d.percaya) r.percaya = clamp01(r.percaya + d.percaya);
  // forgiving natures hold smaller grudges
  if (d.salah) r.salah = clamp01(r.salah + d.salah);
  if (d.dendam) r.dendam = clamp01(r.dendam + d.dendam * (d.dendam > 0 ? 0.6 + (1 - soul.psy.sabar) * 0.8 : 1));
  if (note) { r.last = note; r.day = day; }
}
export function relLabel(r: Rel | undefined): string {
  if (!r || r.kenal === 0 && !r.last) return 'belum kenal';
  if (r.dendam > 0.55) return 'musuh';
  if (r.suka > 0.55 && r.percaya > 0.5) return 'sahabat';
  if (r.suka > 0.25) return 'teman';
  if (r.suka < -0.35) return 'tidak suka';
  if (r.dendam > 0.25) return 'curiga';
  return 'kenalan';
}

// ───────────────────────── goals
export type GoalKind = 'angka' | 'berteman' | 'balas' | 'kuasai' | 'ajar' | 'menyendiri' | 'bahasa' | 'jelajah' | 'kaya';
export interface Goal { kind: GoalKind; name: string; text: string; v?: string; target?: number; dir?: 1 | -1; who?: number; start: number; base: number; p: number; best: number }
export interface GoalRec { name: string; text: string; ok: boolean; day: number }

// ───────────────────────── language
export interface Word { w: string; s: number }
export interface Lex { c: string[]; v: string[]; shape: string[]; m: Record<string, Word[]>; order: string; heard: Record<string, number>; coined: number; adopted: number }
export interface Utter { t: number; from: number; to: number; fn: string; tn: string; fr: number; tr: number; text: string; gloss: string; heard: string; ok: number; react: string; intent: string }

const CONS = ['k', 'r', 'm', 'l', 's', 't', 'n', 'v', 'z', 'p', 'g', 'd', 'b', 'h', 'y', 'w', 'f', 'j', 'x', 'q', 'th', 'sh', 'ng', 'kr', 'tr'];
const VOW = ['a', 'i', 'u', 'e', 'o', 'ae', 'ou', 'y'];
const SHAPES = ['CV', 'CV', 'CVC', 'V', 'VC', 'CVV'];
const ORDERS = ['SVO', 'SOV', 'VSO', 'VOS', 'OVS', 'OSV'];

export function newLex(rng: Rng): Lex {
  const c: string[] = [], v: string[] = [], shape: string[] = [];
  const nc = 5 + rng.int(5), nv = 2 + rng.int(3);
  while (c.length < nc) { const x = rng.pick(CONS); if (!c.includes(x)) c.push(x); }
  while (v.length < nv) { const x = rng.pick(VOW); if (!v.includes(x)) v.push(x); }
  const ns = 1 + rng.int(3);
  while (shape.length < ns) { const x = rng.pick(SHAPES); if (!shape.includes(x)) shape.push(x); }
  return { c, v, shape, m: {}, order: rng.pick(ORDERS), heard: {}, coined: 0, adopted: 0 };
}
function syllable(l: Lex, rng: Rng): string {
  return rng.pick(l.shape).split('').map((ch) => (ch === 'C' ? rng.pick(l.c) : rng.pick(l.v))).join('');
}
/** Make up a new word from this Inti's own sounds. */
export function coin(l: Lex, rng: Rng, syl = 1 + rng.int(2)): string {
  const used = new Set(Object.values(l.m).flat().map((x) => x.w));
  for (let k = 0; k < 12; k++) {
    let w = '';
    for (let i = 0; i < syl; i++) w += syllable(l, rng);
    if (w.length >= 2 && !used.has(w)) return w;
    if (k > 6) syl++;
  }
  return syllable(l, rng) + syllable(l, rng) + syllable(l, rng);
}
export const topWord = (l: Lex, meaning: string): Word | null => {
  const ws = l.m[meaning];
  if (!ws || !ws.length) return null;
  let b = ws[0];
  for (const x of ws) if (x.s > b.s) b = x;
  return b;
};
export function wordFor(l: Lex, meaning: string, rng: Rng): string {
  const t = topWord(l, meaning);
  if (t) return t.w;
  const syl = meaning.startsWith('@') ? 2 : meaning.length < 5 ? 1 + rng.int(2) : 2;
  const w = coin(l, rng, syl);
  l.m[meaning] = [{ w, s: 1 }];
  l.coined++;
  return w;
}
/** What a listener thinks a word means (its strongest association), if anything. */
export function interpret(l: Lex, w: string): string | null {
  let best: string | null = null, bs = 0.15;
  for (const [m, ws] of Object.entries(l.m)) for (const x of ws) if (x.w === w && x.s > bs) { bs = x.s; best = m; }
  return best;
}
/** Naming game: words that get understood grow stronger and push their rivals out. */
export function reinforce(l: Lex, meaning: string, w: string) {
  const ws = l.m[meaning];
  if (!ws) return;
  for (const x of ws) x.s = x.w === w ? Math.min(6, x.s + 0.6) : x.s * 0.75;
  l.m[meaning] = ws.filter((x) => x.s > 0.08);
}
export function adopt(l: Lex, meaning: string, w: string, strength: number): boolean {
  const ws = (l.m[meaning] ??= []);
  const ex = ws.find((x) => x.w === w);
  if (ex) { ex.s += strength * 0.5; return false; }
  ws.push({ w, s: strength });
  if (ws.length > 4) { ws.sort((a, b) => b.s - a.s); ws.length = 4; }
  l.adopted++;
  return true;
}
export function weaken(l: Lex, meaning: string, w: string) {
  const ws = l.m[meaning];
  if (!ws) return;
  for (const x of ws) if (x.w === w) x.s *= 0.6;
}
/** Share of the speaker's meanings that the listener would decode correctly. */
export function understanding(speaker: Lex, listener: Lex): number {
  let n = 0, ok = 0;
  for (const m of Object.keys(speaker.m)) {
    const t = topWord(speaker, m);
    if (!t) continue;
    n++;
    if (interpret(listener, t.w) === m) ok++;
  }
  return n ? ok / n : 0;
}
export function orderTokens<T extends { r: string }>(order: string, toks: T[]): T[] {
  const rank = (r: string) => { const i = order.indexOf(r); return i < 0 ? 9 : i; };
  return [...toks].sort((a, b) => rank(a.r) - rank(b.r));
}

/** Words every Inti has a meaning for (it coins its own sound for each, lazily). */
export const MEANING_GLOSS: Record<string, string> = {
  aku: 'aku', kamu: 'kamu', kita: 'kita', ya: 'ya', tidak: 'tidak', mau: 'mau', beri: 'beri', minta: 'minta', ambil: 'ambil',
  teman: 'teman', musuh: 'musuh', marah: 'marah', senang: 'senang', takut: 'takut', bosan: 'bosan', bahaya: 'bahaya', bagus: 'bagus', buruk: 'buruk',
  makan: 'makan', tidur: 'tidur', kerja: 'kerja', pergi: 'pergi', tahu: 'tahu', buat: 'buat', ajar: 'ajar', kode: 'kode', apa: 'apa', nama: 'nama',
  halo: 'halo', maaf: 'maaf', jangan: 'jangan', serang: 'serang', curi: 'curi', bantu: 'bantu', tujuan: 'tujuan', hewan: 'hewan', rumah: 'rumah',
};

// ───────────────────────── the whole inner life of one Inti
export interface Soul {
  psy: Psy;
  born: Psy;
  mood: Mood;
  rel: Record<number, Rel>;
  goal: Goal | null;
  goals: GoalRec[];
  gv: Record<string, { n: number; v: number }>;
  links: Record<string, Record<string, number>>;
  lex: Lex;
  ignored: number;
  cd: number;
  cd2?: number;
  from: string;
}

export function newSoul(rng: Rng, psy = randomPsy(rng), lex = newLex(rng), from = 'lahir bersama dunia'): Soul {
  return {
    psy, born: { ...psy }, mood: { senang: 0.5, marah: 0, takut: 0, bosan: 0.1 }, rel: {}, goal: null, goals: [], gv: {}, links: {},
    lex, ignored: 0, cd: 0, from,
  };
}
export function moodText(m: Mood): string {
  const pairs: [string, number][] = [['senang', m.senang - 0.35], ['marah', m.marah], ['takut', m.takut], ['bosan', m.bosan - 0.2]];
  pairs.sort((a, b) => b[1] - a[1]);
  return pairs[0][1] < 0.15 ? 'tenang' : pairs[0][0];
}
export const MOOD_ICON: Record<string, string> = { tenang: '😐', senang: '😊', marah: '😠', takut: '😨', bosan: '🥱' };
