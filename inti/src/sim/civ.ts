import { Rng } from './rng';
import { G, GROUND, H, W, findPathWith, idx, inb, isBlocked, isWater, type ObjType, type World } from './world';
import { combine, describe, deviceEffects, pairKey, type ItemDef } from './items';
import type { Fauna } from './fauna';

/**
 * Civilisation layer. Descendants of Inti (and peoples the player seeds) form tribes. Tribes found
 * villages, claim land, farm, cut trees, mine, research by combining materials (the same alchemy
 * Inti uses, so inventions are never from a fixed list), trade, ally, go to war, split apart and
 * unite. Each tribe runs its own law code (rules) that it rewrites when a change works better.
 */

export const CIV_TICK = 20; // civ updates every 20 sim ticks
export const PER_DAY = 2400 / CIV_TICK;
export const YEAR_DAYS = 8;
export const SEASONS = ['Semi', 'Kemarau', 'Gugur', 'Dingin'] as const;

export type CivVar = 'pangan' | 'kayu' | 'batu' | 'penduduk' | 'sisa_rumah' | 'tentara' | 'musuh' | 'ancaman' | 'ilmu' | 'wabah' | 'musim' | 'desa';
export const CIV_VARS: CivVar[] = ['pangan', 'kayu', 'batu', 'penduduk', 'sisa_rumah', 'tentara', 'musuh', 'ancaman', 'ilmu', 'wabah', 'musim', 'desa'];
export type CivAct = 'tani' | 'kumpul' | 'tebang' | 'tambang' | 'riset' | 'latih' | 'bangun' | 'perluas' | 'dagang' | 'serang' | 'damai' | 'ibadah';
export const CIV_ACTS: CivAct[] = ['tani', 'kumpul', 'tebang', 'tambang', 'riset', 'latih', 'bangun', 'perluas', 'dagang', 'serang', 'damai', 'ibadah'];
const JOB_ACTS: CivAct[] = ['tani', 'kumpul', 'tebang', 'tambang', 'riset', 'latih'];
const VAR_RANGE: Record<CivVar, [number, number]> = {
  pangan: [0, 12], kayu: [0, 40], batu: [0, 30], penduduk: [0, 120], sisa_rumah: [0, 20], tentara: [0, 0.5], musuh: [0, 3],
  ancaman: [0, 3], ilmu: [0, 20], wabah: [0, 0.5], musim: [0, 3], desa: [0, 10],
};

export interface CivRule { v: CivVar; op: '<' | '>'; k: number; act: CivAct; w: number }
export interface Policy { rules: CivRule[]; v: number }
export interface Culture { agresi: number; dagang: number; ilmu: number; ekspansi: number; iman: number; rajin: number }
export interface Leader { name: string; age: number; life: number; berani: number; bijak: number; serakah: number }
export interface Bonus { weapon: number; tool: Partial<Record<ObjType, number>>; farm: number; research: number; boat: string | null; medicine: number; defense: number; speed: number; food: number }

export interface Tribe {
  id: number; name: string; hue: number; born: number; founder: string; parent: number | null; alive: boolean;
  culture: Culture; leader: Leader;
  policy: Policy; best: Policy; bestRate: number; trial: boolean; eraStart: number; scoreStart: number; changes: number;
  known: string[]; tried: string[]; research: number; tier: number; era: string;
  faith: string | null; kingdom: boolean;
  rel: Record<string, number>; wars: number[]; allies: number[]; tired: Record<string, number>;
  livestock: string | null; immune: number;
  stats: { won: number; lost: number; inventions: number; peak: number; captured: number };
  bonus: Bonus;
  lawLog: { v: number; day: number; text: string }[];
}
export interface Village {
  id: number; tribe: number; name: string; x: number; y: number; pop: number; food: number; wood: number; stone: number;
  soldiers: number; sick: number; level: 'desa' | 'kota'; founded: number; happy: number; capital: boolean;
  work: Partial<Record<CivAct, number>>; chop: number; mine: number; gather: number;
}
export interface Unit {
  id: number; kind: 'tentara' | 'perantau' | 'pedagang'; tribe: number; from: number; to: number;
  x: number; y: number; path: number[]; str: number; pop: number; ttl: number; tx: number; ty: number;
}
export interface Hist { day: number; text: string; kind: string }
export interface Civ { tribes: Tribe[]; villages: Village[]; units: Unit[]; terr: number[]; nextId: number; terrRev: number }

export interface CivCtx {
  rng: Rng; day: number; season: number; tick: number;
  world: World; items: Record<string, ItemDef>; seed: number; fauna: Fauna;
  hist(text: string, kind: string): void;
  onStructChange(): void;
  home: { x: number; y: number };
  rainAt(x: number, y: number): boolean;
  drought: boolean;
}

export function newCiv(): Civ { return { tribes: [], villages: [], units: [], terr: new Array(W * H).fill(0), nextId: 1, terrRev: 0 }; }

// ─────────────────────────────── names
const SYL = ['ka', 'ra', 'nu', 'sa', 'ti', 'ma', 'lo', 've', 'da', 'ri', 'gan', 'tor', 'mi', 'su', 'ba', 'ya', 'ke', 'lin', 'wa', 'ro', 'pa', 'den', 'zu', 'ha'];
export function makeName(rng: Rng, n = 2 + rng.int(2)) {
  let s = '';
  for (let i = 0; i < n; i++) s += SYL[rng.int(SYL.length)];
  return s[0].toUpperCase() + s.slice(1);
}
const titleOf = (t: Tribe) => (t.kingdom ? `Kerajaan ${t.name}` : `Suku ${t.name}`);
export const tribeTitle = titleOf;

// ─────────────────────────────── law code (rules)
export function printCivRule(r: CivRule) {
  const k = r.v === 'tentara' || r.v === 'wabah' ? r.k.toFixed(2) : r.v === 'ancaman' ? r.k.toFixed(1) : String(Math.round(r.k));
  return `JIKA ${r.v} ${r.op} ${k} MAKA ${r.act}${r.w !== 1 ? ` ×${r.w.toFixed(1)}` : ''}`;
}
function randRule(rng: Rng): CivRule {
  const v = CIV_VARS[rng.int(CIV_VARS.length)];
  const [lo, hi] = VAR_RANGE[v];
  return { v, op: rng.chance(0.5) ? '<' : '>', k: lo + rng.next() * (hi - lo), act: CIV_ACTS[rng.int(CIV_ACTS.length)], w: 0.5 + rng.next() * 2 };
}
function startPolicy(rng: Rng, c: Culture): Policy {
  const rules: CivRule[] = [
    { v: 'pangan', op: '<', k: 3 + rng.next() * 3, act: 'tani', w: 2 },
    { v: 'kayu', op: '<', k: 6 + rng.next() * 10, act: 'tebang', w: 1.2 },
    { v: 'musuh', op: '>', k: 0.5, act: 'latih', w: 1.5 + c.agresi },
  ];
  if (c.ilmu > 0.5) rules.push({ v: 'pangan', op: '>', k: 5, act: 'riset', w: 1 + c.ilmu });
  if (c.ekspansi > 0.5) rules.push({ v: 'penduduk', op: '>', k: 22 + rng.int(20), act: 'perluas', w: 1 + c.ekspansi });
  if (rng.chance(0.6)) rules.push(randRule(rng));
  return { rules, v: 1 };
}
function mutatePolicy(p: Policy, rng: Rng): { p: Policy; why: string } {
  const rules = p.rules.map((r) => ({ ...r }));
  const r = rng.next();
  let why = '';
  if (r < 0.3 && rules.length) {
    const x = rules[rng.int(rules.length)];
    const [lo, hi] = VAR_RANGE[x.v];
    x.k = Math.max(lo, Math.min(hi, x.k + (rng.next() - 0.5) * (hi - lo) * 0.35));
    why = `mengubah batas: ${printCivRule(x)}`;
  } else if (r < 0.45 && rules.length) {
    const x = rules[rng.int(rules.length)];
    x.act = CIV_ACTS[rng.int(CIV_ACTS.length)];
    why = `mengganti tindakan: ${printCivRule(x)}`;
  } else if (r < 0.6 && rules.length) {
    const x = rules[rng.int(rules.length)];
    x.w = Math.max(0.2, Math.min(4, x.w * (0.6 + rng.next() * 0.9)));
    why = `mengubah bobot: ${printCivRule(x)}`;
  } else if (r < 0.85 && rules.length < 9) {
    const x = randRule(rng); rules.push(x);
    why = `menambah hukum: ${printCivRule(x)}`;
  } else if (rules.length > 1) {
    const [x] = rules.splice(rng.int(rules.length), 1);
    why = `menghapus hukum: ${printCivRule(x)}`;
  } else { const x = randRule(rng); rules.push(x); why = `menambah hukum: ${printCivRule(x)}`; }
  return { p: { rules, v: p.v }, why };
}
function crossPolicy(a: Policy, b: Policy, rng: Rng): Policy {
  const rules: CivRule[] = [];
  for (const r of [...a.rules, ...b.rules]) if (rng.chance(0.5) && rules.length < 9) rules.push({ ...r });
  if (!rules.length) rules.push({ ...a.rules[0] });
  return { rules, v: Math.max(a.v, b.v) };
}

// ─────────────────────────────── helpers
const tribeOf = (c: Civ, id: number) => c.tribes.find((t) => t.id === id);
const villagesOf = (c: Civ, t: number) => c.villages.filter((v) => v.tribe === t);
export const popOf = (c: Civ, t: number) => villagesOf(c, t).reduce((n, v) => n + v.pop, 0);
const soldiersOf = (c: Civ, t: number) => villagesOf(c, t).reduce((n, v) => n + v.soldiers, 0) + c.units.filter((u) => u.tribe === t && u.kind === 'tentara').reduce((n, u) => n + u.str, 0);
export const powerOf = (c: Civ, t: Tribe) => soldiersOf(c, t.id) * (1 + t.bonus.weapon * 0.12) * (0.8 + t.leader.berani * 0.4) + popOf(c, t.id) * 0.1;
const rel = (a: Tribe, b: Tribe) => a.rel[b.id] ?? 0;
function addRel(a: Tribe, b: Tribe, d: number) {
  a.rel[b.id] = Math.max(-100, Math.min(100, rel(a, b) + d));
  b.rel[a.id] = Math.max(-100, Math.min(100, rel(b, a) + d));
}
const cultureDist = (a: Culture, b: Culture) => (Object.keys(a) as (keyof Culture)[]).reduce((n, k) => n + Math.abs(a[k] - b[k]), 0) / 6;
function mutateCulture(c: Culture, rng: Rng, amt: number): Culture {
  const o = { ...c };
  for (const k of Object.keys(o) as (keyof Culture)[]) o[k] = Math.max(0, Math.min(1, o[k] + (rng.next() - 0.5) * amt));
  return o;
}
function newLeader(rng: Rng): Leader {
  return { name: makeName(rng, 2), age: 0, life: 14 + rng.int(24), berani: rng.next(), bijak: rng.next(), serakah: rng.next() };
}
export function leaderTraits(l: Leader) {
  const t: string[] = [];
  if (l.berani > 0.7) t.push('pemberani'); else if (l.berani < 0.3) t.push('penakut');
  if (l.bijak > 0.7) t.push('bijak'); else if (l.bijak < 0.25) t.push('ceroboh');
  if (l.serakah > 0.7) t.push('serakah'); else if (l.serakah < 0.25) t.push('dermawan');
  return t.length ? t : ['biasa'];
}

export function computeBonus(t: Tribe, items: Record<string, ItemDef>): Bonus {
  const b: Bonus = { weapon: 1, tool: {}, farm: 0, research: 0, boat: null, medicine: t.immune, defense: 1, speed: 0, food: 0 };
  for (const id of t.known) {
    const d = items[id];
    if (!d) continue;
    if (d.kind === 'senjata') b.weapon = Math.max(b.weapon, d.power ?? 1);
    if (d.kind === 'alat' && d.toolFor) b.tool[d.toolFor] = Math.max(b.tool[d.toolFor] ?? 0, d.power ?? 1);
    if (d.kind === 'alat') b.weapon = Math.max(b.weapon, Math.round((d.props.tajam ?? 0) / 2));
    if (d.kind === 'perangkat') { const e = deviceEffects(d); b.farm += e.food * 0.08; b.research += e.light * 0.04; b.speed += e.speed * 0.15; }
    if (d.kind === 'ilmu' && !d.base) b.research += 0.15;
    if (d.kind === 'makanan') { b.food = Math.max(b.food, (d.food ?? 0) / 100); if ((d.props.gizi ?? 0) >= 8) b.medicine = Math.max(b.medicine, 0.5); }
    if (d.kind === 'bahan') { b.defense = Math.max(b.defense, d.power ?? 1); if (!d.base && (d.props.keras ?? 0) >= 7 && !b.boat) b.boat = d.name; }
  }
  b.farm = Math.min(1.5, b.farm); b.research = Math.min(2, b.research); b.speed = Math.min(0.8, b.speed);
  return b;
}

// ─────────────────────────────── founding
function siteScore(w: World, c: Civ, x: number, y: number): number {
  if (!inb(x, y) || isBlocked(w.ground[idx(x, y)]) || w.st[idx(x, y)]) return -1;
  let sc = 0, water = 0;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const nx = x + dx, ny = y + dy;
    if (!inb(nx, ny)) { sc -= 1; continue; }
    const i = idx(nx, ny), g = w.ground[i];
    if (c.terr[i]) sc -= 1.5;
    if (isWater(g)) { water++; continue; }
    if (g === G.GUNUNG) { sc -= 0.3; continue; }
    if (GROUND[g].grass) sc += 1;
    if (g === G.SALJU || g === G.GURUN || g === G.KAWAH) sc -= 0.6;
    const o = w.obj[i];
    if (o) sc += o.t === 'tree' || o.t === 'bush' ? 0.6 : o.t === 'rock' ? 0.8 : 0.3;
  }
  if (water > 0 && water < 30) sc += 8;
  for (const v of c.villages) { const d = Math.hypot(v.x - x, v.y - y); if (d < 9) return -1; }
  return sc;
}
export function findSite(w: World, c: Civ, rng: Rng, cx: number, cy: number, rMin: number, rMax: number, home: { x: number; y: number }, tribe?: number): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null, bs = 10;
  for (let k = 0; k < 90; k++) {
    const a = rng.next() * Math.PI * 2, d = rMin + rng.next() * (rMax - rMin);
    const x = Math.round(cx + Math.cos(a) * d), y = Math.round(cy + Math.sin(a) * d);
    if (Math.hypot(x - home.x, y - home.y) < 13) continue;
    if (tribe !== undefined) { const o = c.terr[inb(x, y) ? idx(x, y) : 0]; if (o && c.villages.find((v) => v.id === o)?.tribe !== tribe) continue; }
    const sc = siteScore(w, c, x, y);
    if (sc > bs) { bs = sc; best = { x, y }; }
  }
  return best;
}

export function foundTribe(c: Civ, ctx: CivCtx, x: number, y: number, opt: { founder: string; pop: number; known?: string[]; faith?: string | null; parent?: Tribe; culture?: Culture; name?: string }): Tribe {
  const rng = ctx.rng;
  const culture = opt.culture ?? { agresi: rng.next(), dagang: rng.next(), ilmu: rng.next(), ekspansi: rng.next(), iman: rng.next(), rajin: rng.next() };
  const names = new Set(c.tribes.map((t) => t.name));
  let name = opt.name ?? makeName(rng);
  while (names.has(name)) name = makeName(rng);
  const policy = opt.parent ? mutatePolicy(opt.parent.best, rng).p : startPolicy(rng, culture);
  const t: Tribe = {
    id: c.nextId++, name, hue: (rng.int(36) * 10 + 5) % 360, born: ctx.day, founder: opt.founder, parent: opt.parent?.id ?? null, alive: true,
    culture, leader: newLeader(rng),
    policy, best: policy, bestRate: -Infinity, trial: false, eraStart: ctx.tick, scoreStart: 0, changes: 0,
    known: [...new Set(opt.known ?? ['kayu', 'batu', 'buah', 'serat'])], tried: [], research: 0, tier: 0, era: 'Zaman Batu',
    faith: opt.faith ?? null, kingdom: false, rel: {}, wars: [], allies: [], tired: {}, livestock: null, immune: 0,
    stats: { won: 0, lost: 0, inventions: 0, peak: opt.pop, captured: 0 }, bonus: null as unknown as Bonus, lawLog: [],
  };
  // tribes that share a parent or a faith start friendlier
  for (const o of c.tribes) if (o.alive) {
    let r0 = 20 - cultureDist(t.culture, o.culture) * 60;
    if (o.id === t.parent || o.parent === t.parent && t.parent !== null) r0 += 25;
    if (t.faith && o.faith === t.faith) r0 += 15;
    t.rel[o.id] = r0; o.rel[t.id] = r0;
  }
  t.tier = Math.max(0, ...t.known.map((k) => ctx.items[k]?.tier ?? 0));
  t.bonus = computeBonus(t, ctx.items);
  c.tribes.push(t);
  foundVillage(c, ctx, t, x, y, opt.pop, true);
  return t;
}

function foundVillage(c: Civ, ctx: CivCtx, t: Tribe, x: number, y: number, pop: number, capital = false): Village {
  const v: Village = {
    id: c.nextId++, tribe: t.id, name: makeName(ctx.rng, 2), x: x + 0.5, y: y + 0.5, pop, food: pop * 4, wood: 6, stone: 2,
    soldiers: 0, sick: 0, level: 'desa', founded: ctx.day, happy: 0.7, capital, work: {}, chop: 0, mine: 0, gather: 0,
  };
  c.villages.push(v);
  const w = ctx.world;
  const i = idx(x, y);
  w.obj[i] = null;
  w.st[i] = { t: 'balai', mat: '', crop: 0, own: v.id };
  ctx.onStructChange();
  claim(c, ctx.world);
  for (let k = 0; k < Math.ceil(pop / 5); k++) placeBuilding(c, w, v, 'rumah');
  for (let k = 0; k < 2; k++) placeBuilding(c, w, v, 'ladang');
  return v;
}

// ─────────────────────────────── territory
export function claim(c: Civ, w: World) {
  const best = new Float32Array(W * H).fill(Infinity);
  const out = new Array(W * H).fill(0);
  for (const v of c.villages) {
    const r = Math.min(10, 3.5 + Math.sqrt(v.pop) * 0.9 + (v.level === 'kota' ? 1.5 : 0));
    const R = Math.ceil(r);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const x = Math.floor(v.x) + dx, y = Math.floor(v.y) + dy;
      if (!inb(x, y)) continue;
      const d = Math.hypot(dx, dy) / r;
      if (d > 1) continue;
      const i = idx(x, y);
      if (w.ground[i] === G.LAUT) continue;
      if (d < best[i]) { best[i] = d; out[i] = v.id; }
    }
  }
  let changed = false;
  for (let i = 0; i < out.length; i++) if (c.terr[i] !== out[i]) { c.terr[i] = out[i]; changed = true; }
  if (changed) c.terrRev++;
}

function placeBuilding(c: Civ, w: World, v: Village, t: 'rumah' | 'ladang' | 'kuil' | 'menara' | 'pasar'): boolean {
  const cx = Math.floor(v.x), cy = Math.floor(v.y);
  for (let r = 1; r <= 7; r++) {
    const cand: number[] = [];
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const x = cx + dx, y = cy + dy;
      if (!inb(x, y)) continue;
      const i = idx(x, y), g = w.ground[i];
      if (isBlocked(g) || w.st[i] || c.terr[i] !== v.id) continue;
      if (t === 'ladang' && !(GROUND[g].grass || g === G.PANTAI || g === G.ABU)) continue;
      if (t === 'ladang' && r < 2) continue;
      if (t !== 'ladang' && r > 4) continue;
      if (w.obj[i] && (w.obj[i]!.t === 'rock' || w.obj[i]!.t === 'crystal')) continue;
      // keep a walkway pattern: houses on a checkerboard so the village does not wall itself in
      if (t !== 'ladang' && (x + y) % 2 === 0 && r > 1) continue;
      cand.push(i);
    }
    if (cand.length) {
      const i = cand[(v.id * 7 + c.villages.length) % cand.length];
      if (w.obj[i]?.t === 'tree') v.wood += 2;
      w.obj[i] = null;
      w.st[i] = { t, mat: '', crop: t === 'ladang' ? 0 : 0, own: v.id };
      return true;
    }
  }
  return false;
}
function nearestObj(w: World, c: Civ, v: Village, types: ObjType[], r = 10): number {
  const cx = Math.floor(v.x), cy = Math.floor(v.y);
  let best = -1, bd = Infinity;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const x = cx + dx, y = cy + dy;
    if (!inb(x, y)) continue;
    const i = idx(x, y);
    const o = w.obj[i];
    if (!o || !types.includes(o.t) || (c.terr[i] && c.terr[i] !== v.id)) continue;
    const d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

// ─────────────────────────────── policy evaluation
function tribeVars(c: Civ, t: Tribe, season: number): Record<CivVar, number> {
  const vs = villagesOf(c, t.id);
  const pop = vs.reduce((n, v) => n + v.pop, 0) || 1;
  const food = vs.reduce((n, v) => n + v.food, 0);
  let threat = 0;
  for (const e of t.wars) { const o = tribeOf(c, e); if (o) threat = Math.max(threat, powerOf(c, o) / Math.max(1, powerOf(c, t))); }
  return {
    pangan: food / pop, kayu: vs.reduce((n, v) => n + v.wood, 0), batu: vs.reduce((n, v) => n + v.stone, 0), penduduk: pop,
    sisa_rumah: 0, tentara: vs.reduce((n, v) => n + v.soldiers, 0) / pop, musuh: t.wars.length, ancaman: threat,
    ilmu: t.stats.inventions, wabah: vs.reduce((n, v) => n + v.sick, 0) / pop, musim: season, desa: vs.length,
  };
}
function weights(t: Tribe, vars: Record<CivVar, number>): Record<CivAct, number> {
  const c = t.culture;
  const w: Record<CivAct, number> = {
    tani: 1.6, kumpul: 0.7, tebang: 0.5 + c.rajin * 0.4, tambang: 0.3 + c.rajin * 0.3, riset: 0.15 + c.ilmu * 0.6, latih: 0.08 + c.agresi * 0.35,
    bangun: 0.3, perluas: c.ekspansi * 0.5, dagang: c.dagang * 0.5, serang: c.agresi * 0.4 + t.leader.berani * 0.2 - t.leader.bijak * 0.15, damai: (1 - c.agresi) * 0.3 + t.leader.bijak * 0.2, ibadah: c.iman * 0.3,
  };
  for (const r of t.policy.rules) {
    const v = vars[r.v];
    if (r.op === '<' ? v < r.k : v > r.k) w[r.act] += r.w;
  }
  return w;
}
function score(c: Civ, t: Tribe) {
  const vs = villagesOf(c, t.id);
  const pop = vs.reduce((n, v) => n + v.pop, 0);
  const food = vs.reduce((n, v) => n + v.food, 0);
  return Math.log(1 + pop) * 3 + Math.log(1 + food) * 0.6 + vs.length * 0.8 + t.stats.inventions * 0.25 + t.stats.won * 0.3 - t.stats.lost * 0.3;
}

// ─────────────────────────────── main update (every CIV_TICK ticks)
export function stepCiv(c: Civ, ctx: CivCtx) {
  const { rng, world: w } = ctx;
  const dt = 1 / PER_DAY;
  const seasonMult = [1.2, 1.0, 1.05, 0.45][ctx.season] * (ctx.drought ? 0.55 : 1);
  for (const v of c.villages) {
    const t = tribeOf(c, v.tribe)!;
    const vars = tribeVars(c, t, ctx.season);
    const wt = weights(t, vars);
    const jobSum = JOB_ACTS.reduce((n, a) => n + Math.max(0, wt[a]), 0) || 1;
    const share = (a: CivAct) => Math.max(0, wt[a]) / jobSum;
    for (const a of JOB_ACTS) v.work[a] = share(a);
    const healthy = Math.max(0, v.pop - v.sick);
    const workers = Math.max(0, healthy * 0.7 - v.soldiers);
    const spd = 1 + t.bonus.speed + (t.culture.rajin - 0.5) * 0.2;
    // food: farms and gathering
    const farms = countFarmsCached(w, v, ctx.tick);
    const farmers = workers * share('tani');
    const rain = ctx.rainAt(v.x, v.y) ? 1.25 : 1;
    const farmOut = Math.min(farmers, farms * 3) * 2.5 * seasonMult * rain * (1 + t.bonus.farm) * spd + Math.max(0, farmers - farms * 3) * 1.1;
    const gatherers = workers * share('kumpul');
    const gatherOut = gatherers * 1.7 * (1 + (t.bonus.tool.bush ?? 0) * 0.1) * spd * (ctx.season === 3 ? 0.6 : 1);
    v.food += (farmOut + gatherOut) * (1 + t.bonus.food * 0.3) * dt;
    v.gather += gatherers * dt;
    if (v.gather > 6) { // gathering uses up wild food nearby
      v.gather = 0;
      const b = nearestObj(w, c, v, ['bush'], 8);
      if (b >= 0) { const o = w.obj[b]!; o.amt--; if (o.amt <= 0) w.obj[b] = null; }
      // hunters take a wild animal now and then
      const prey = ctx.fauna.animals.find((a) => !a.tame && c.terr[idx(Math.floor(a.x), Math.floor(a.y))] === v.id && a.g.temper < 0.7);
      if (prey && rng.chance(0.4 + t.bonus.weapon * 0.03)) { ctx.fauna.animals.splice(ctx.fauna.animals.indexOf(prey), 1); v.food += 6 + prey.g.size * 6; }
    }
    // wood and stone come from real trees and rocks, which disappear
    const chop = workers * share('tebang') * spd * (1 + (t.bonus.tool.tree ?? 0) * 0.15);
    v.chop += chop * dt * 0.9;
    if (v.chop >= 3) {
      const tr = nearestObj(w, c, v, ['tree'], 10);
      if (tr >= 0) { const o = w.obj[tr]!; const n = Math.min(o.amt, 2); o.amt -= n; v.wood += n * 2; if (o.amt <= 0) w.obj[tr] = null; v.chop -= 3; }
      else { v.wood += 0.6; v.chop -= 3; }
    }
    const mine = workers * share('tambang') * spd * (1 + (t.bonus.tool.rock ?? 0) * 0.15);
    v.mine += mine * dt * 0.7;
    if (v.mine >= 3) {
      const rk = nearestObj(w, c, v, ['rock', 'clay', 'crystal'], 10);
      if (rk >= 0) {
        const o = w.obj[rk]!; o.amt--; v.stone += 2; if (o.amt <= 0) w.obj[rk] = null;
        if (o.t === 'crystal' && !t.known.includes('kristal')) { t.known.push('kristal'); ctx.hist(`${titleOf(t)} menemukan kristal di tanahnya.`, 'penemuan'); }
        if (o.t === 'clay' && !t.known.includes('liat')) t.known.push('liat');
      } else v.stone += 0.3;
      v.mine -= 3;
    }
    t.research += workers * share('riset') * 0.55 * (1 + t.bonus.research) * (0.5 + t.culture.ilmu) * dt;
    // soldiers trained from workers
    const wantSoldiers = healthy * Math.min(0.45, share('latih') * 1.4 + (t.wars.length ? 0.12 : 0));
    v.soldiers += (wantSoldiers - v.soldiers) * 0.6 * dt;
    v.soldiers = Math.max(0, Math.min(v.soldiers, healthy * 0.5));
    // eating, births and deaths
    v.food -= v.pop * 1.0 * dt;
    const houses = countBuildingsCached(w, v, 'rumah', ctx.tick);
    const capacity = 6 + houses * 5;
    if (v.food <= 0) {
      v.food = 0;
      v.pop = Math.max(0, v.pop - v.pop * 0.12 * dt);
      v.happy = Math.max(0, v.happy - 0.3 * dt);
    } else {
      const perHead = v.food / Math.max(1, v.pop);
      if (perHead > 2 && v.pop < capacity) v.pop += v.pop * 0.22 * Math.min(1.5, perHead / 4) * (0.6 + v.happy * 0.6) * dt;
      v.happy = Math.min(1, v.happy + (perHead > 3 ? 0.05 : -0.02) * dt);
    }
    v.food = Math.min(v.food, v.pop * 14 + 20);
    v.pop = Math.max(0, v.pop - v.pop * 0.004 * dt);
    // building
    const wantHouse = v.pop > capacity - 3;
    const woodCost = t.tier >= 2 ? 3 : 4, stoneCost = t.tier >= 2 ? 1 : 0;
    if ((wantHouse || wt.bangun > 1.5) && v.wood >= woodCost && v.stone >= stoneCost && houses < 26 && rng.chance(0.08)) {
      if (placeBuilding(c, w, v, 'rumah')) { v.wood -= woodCost; v.stone -= stoneCost; ctx.onStructChange(); }
    }
    if (farmers > farms * 3 - 1 && v.wood >= 1 && farms < 20 && rng.chance(0.05)) {
      if (placeBuilding(c, w, v, 'ladang')) { v.wood -= 1; ctx.onStructChange(); }
    }
    if (t.faith && v.pop > 18 && wt.ibadah > 0.5 && v.stone >= 6 && rng.chance(0.01) && !countBuildingsCached(w, v, 'kuil', ctx.tick)) {
      if (placeBuilding(c, w, v, 'kuil')) { v.stone -= 6; ctx.hist(`${titleOf(t)} membangun kuil untuk ${t.faith} di ${v.name}.`, 'tuhan'); ctx.onStructChange(); }
    }
    if (t.wars.length && v.stone >= 8 && t.bonus.defense >= 2 && rng.chance(0.01) && countBuildingsCached(w, v, 'menara', ctx.tick) < 2) {
      if (placeBuilding(c, w, v, 'menara')) { v.stone -= 8; ctx.onStructChange(); }
    }
    if (v.level === 'kota' && t.culture.dagang > 0.4 && v.wood >= 6 && rng.chance(0.006) && !countBuildingsCached(w, v, 'pasar', ctx.tick)) {
      if (placeBuilding(c, w, v, 'pasar')) { v.wood -= 6; ctx.onStructChange(); }
    }
    // crops on village fields grow (visual)
    if (ctx.tick % (CIV_TICK * 6) === 0) for (const i of fieldsOf(w, v)) { const s = w.st[i]; if (!s || s.t !== 'ladang') continue; s.crop = s.crop >= 1 ? 0.05 : Math.min(1, s.crop + 0.06 * seasonMult); }
    // a village becomes a town
    if (v.level === 'desa' && v.pop >= 40 && t.tier >= 1) { v.level = 'kota'; ctx.hist(`${v.name} (${titleOf(t)}) tumbuh menjadi kota.`, 'suku'); }
    // dangerous animals raid villages
    if (rng.chance(0.004)) {
      const beast = ctx.fauna.animals.find((a) => !a.tame && a.g.temper > 0.65 && Math.hypot(a.x - v.x, a.y - v.y) < 6);
      if (beast) {
        if (v.soldiers * (1 + t.bonus.weapon * 0.1) > beast.g.size * 4) { ctx.fauna.animals.splice(ctx.fauna.animals.indexOf(beast), 1); v.food += 8; }
        else { v.pop -= Math.min(v.pop * 0.2, 1 + beast.g.size * 0.5); ctx.hist(`${ctx.fauna.species[beast.sp]?.name ?? 'Hewan buas'} menyerang ${v.name}.`, 'hewan'); }
      }
    }
  }
  // remove empty villages
  for (const v of [...c.villages]) if (v.pop < 1) destroyVillage(c, ctx, v, `${v.name} ditinggalkan karena penduduknya habis.`);
  // units
  for (const u of [...c.units]) stepUnit(c, ctx, u);
  // once a day: decisions, research, diplomacy, laws, leaders
  if (ctx.tick % 2400 === 600) daily(c, ctx);
  if (ctx.tick % 240 === 0) claim(c, w);
}

const fieldCache = new Map<number, { tick: number; fields: number[]; counts: Record<string, number> }>();
function scanVillage(w: World, v: Village, tick: number) {
  let e = fieldCache.get(v.id);
  if (e && tick - e.tick < CIV_TICK * 12) return e;
  const fields: number[] = [];
  const counts: Record<string, number> = {};
  const cx = Math.floor(v.x), cy = Math.floor(v.y);
  for (let dy = -9; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) {
    const x = cx + dx, y = cy + dy;
    if (!inb(x, y)) continue;
    const i = idx(x, y), s = w.st[i];
    if (!s || s.own !== v.id) continue;
    counts[s.t] = (counts[s.t] ?? 0) + 1;
    if (s.t === 'ladang') fields.push(i);
  }
  e = { tick, fields, counts };
  fieldCache.set(v.id, e);
  return e;
}
const countFarmsCached = (w: World, v: Village, tick: number) => scanVillage(w, v, tick).counts.ladang ?? 0;
const countBuildingsCached = (w: World, v: Village, t: string, tick: number) => scanVillage(w, v, tick).counts[t] ?? 0;
const fieldsOf = (w: World, v: Village) => scanVillage(w, v, -1e9).fields;
export function forgetVillageCache() { fieldCache.clear(); }

export function destroyVillage(c: Civ, ctx: CivCtx, v: Village, why: string | null) {
  const w = ctx.world;
  for (let i = 0; i < w.st.length; i++) { const s = w.st[i]; if (s && s.own === v.id) w.st[i] = null; }
  c.villages = c.villages.filter((x) => x !== v);
  fieldCache.delete(v.id);
  ctx.onStructChange();
  if (why) ctx.hist(why, 'suku');
  const t = tribeOf(c, v.tribe);
  if (t && t.alive && !villagesOf(c, t.id).length) fallTribe(c, ctx, t);
  claim(c, w);
}
function fallTribe(c: Civ, ctx: CivCtx, t: Tribe) {
  t.alive = false;
  ctx.hist(`${titleOf(t)} runtuh dan lenyap dari dunia.`, 'perang');
  for (const o of c.tribes) { o.wars = o.wars.filter((x) => x !== t.id); o.allies = o.allies.filter((x) => x !== t.id); }
  c.units = c.units.filter((u) => u.tribe !== t.id);
}

// ─────────────────────────────── units: armies, settlers, traders
function unitPath(c: Civ, w: World, t: Tribe, sx: number, sy: number, gx: number, gy: number) {
  const boat = !!t.bonus.boat;
  return findPathWith(Math.floor(sx), Math.floor(sy), gx, gy, (i) => {
    const g = w.ground[i];
    if (g === G.GUNUNG) return 0;
    if (isWater(g)) return boat ? 1.6 : 0;
    const s = w.st[i];
    if (s && s.t === 'wall') return 0;
    return GROUND[g].slow ? 1 / GROUND[g].slow : 1;
  }, 14000);
}
function sendUnit(c: Civ, ctx: CivCtx, t: Tribe, from: Village, kind: Unit['kind'], gx: number, gy: number, to: number, str: number, pop: number): Unit | null {
  const path = unitPath(c, ctx.world, t, from.x, from.y, gx, gy);
  if (!path || !path.length) return null;
  const u: Unit = { id: c.nextId++, kind, tribe: t.id, from: from.id, to, x: from.x, y: from.y, path, str, pop, ttl: 2400 * 4, tx: gx, ty: gy };
  c.units.push(u);
  return u;
}
function stepUnit(c: Civ, ctx: CivCtx, u: Unit) {
  const t = tribeOf(c, u.tribe);
  u.ttl -= CIV_TICK;
  if (!t || !t.alive || u.ttl <= 0) { c.units = c.units.filter((x) => x !== u); return; }
  // move along the path (units update every civ tick, so they take several steps)
  let budget = (u.kind === 'pedagang' ? 0.075 : 0.065) * CIV_TICK;
  while (budget > 0 && u.path.length) {
    const nx = (u.path[0] % W) + 0.5, ny = ((u.path[0] / W) | 0) + 0.5;
    const d = Math.hypot(nx - u.x, ny - u.y);
    if (d <= budget) { u.x = nx; u.y = ny; u.path.shift(); budget -= d; } else { u.x += ((nx - u.x) / d) * budget; u.y += ((ny - u.y) / d) * budget; budget = 0; }
  }
  if (u.path.length) return;
  c.units = c.units.filter((x) => x !== u);
  if (u.kind === 'perantau') {
    const near = c.villages.some((v) => Math.hypot(v.x - u.tx, v.y - u.ty) < 8);
    if (near || isBlocked(ctx.world.ground[idx(u.tx, u.ty)])) { const home = c.villages.find((v) => v.id === u.from); if (home) home.pop += u.pop; return; }
    const v = foundVillage(c, ctx, t, u.tx, u.ty, u.pop);
    ctx.hist(`Perantau ${titleOf(t)} mendirikan desa ${v.name}.`, 'suku');
    checkKingdom(c, ctx, t);
  } else if (u.kind === 'pedagang') {
    const v = c.villages.find((x) => x.id === u.to);
    const home = c.villages.find((x) => x.id === u.from);
    if (!v) return;
    const o = tribeOf(c, v.tribe)!;
    const gain = 4 + u.str;
    v.food += gain; if (home) home.food += gain;
    v.wood += 2; if (home) home.stone += 2;
    if (o.id !== t.id) {
      addRel(t, o, 6);
      // ideas travel with traders
      const theirs = o.known.filter((k) => !t.known.includes(k));
      const ours = t.known.filter((k) => !o.known.includes(k));
      if (theirs.length && ctx.rng.chance(0.35)) { const k = ctx.rng.pick(theirs); t.known.push(k); t.bonus = computeBonus(t, ctx.items); ctx.hist(`Pedagang ${titleOf(t)} membawa pulang ilmu ${ctx.items[k]?.name} dari ${titleOf(o)}.`, 'dagang'); }
      if (ours.length && ctx.rng.chance(0.35)) { const k = ctx.rng.pick(ours); o.known.push(k); o.bonus = computeBonus(o, ctx.items); }
      if (home && v.sick > 0 && ctx.rng.chance(0.3)) home.sick += 1;
      if (home && home.sick > 0 && ctx.rng.chance(0.3)) v.sick += 1;
    }
  } else if (u.kind === 'tentara') {
    const v = c.villages.find((x) => x.id === u.to);
    if (!v) { const home = c.villages.find((x) => x.id === u.from); if (home) home.soldiers += u.str; return; }
    const o = tribeOf(c, v.tribe)!;
    if (o.id === t.id || !t.wars.includes(o.id)) { const home = c.villages.find((x) => x.id === u.from); if (home) home.soldiers += u.str; return; }
    battle(c, ctx, t, u, o, v);
  }
}
function battle(c: Civ, ctx: CivCtx, t: Tribe, u: Unit, o: Tribe, v: Village) {
  const rng = ctx.rng;
  const att = u.str * (1 + t.bonus.weapon * 0.12) * (0.8 + t.leader.berani * 0.4) * (0.75 + rng.next() * 0.5);
  const towers = countBuildingsCached(ctx.world, v, 'menara', ctx.tick);
  const def = (v.soldiers * (1 + o.bonus.weapon * 0.12) + v.pop * 0.22) * (1 + (o.bonus.defense - 1) * 0.06 + towers * 0.25) * (v.level === 'kota' ? 1.25 : 1) * (0.75 + rng.next() * 0.5);
  t.tired[o.id] = (t.tired[o.id] ?? 0) + 6;
  o.tired[t.id] = (o.tired[t.id] ?? 0) + 6;
  if (att > def) {
    const lost = v.pop * 0.3;
    v.pop -= lost; v.soldiers = u.str * 0.5; v.happy = 0.3;
    const prev = o;
    t.stats.won++; o.stats.lost++; t.stats.captured++;
    o.tired[t.id] += 8;
    // houses change hands with the village
    v.tribe = t.id;
    v.capital = false;
    ctx.hist(`Pasukan ${titleOf(t)} merebut ${v.name} dari ${titleOf(prev)}.`, 'perang');
    if (!villagesOf(c, prev.id).length) fallTribe(c, ctx, prev);
    else if (!villagesOf(c, prev.id).some((x) => x.capital)) villagesOf(c, prev.id).sort((a, b) => b.pop - a.pop)[0].capital = true;
    // the defeated's knowledge can be learned by the winner
    const loot = prev.known.filter((k) => !t.known.includes(k));
    if (loot.length) { const k = rng.pick(loot); t.known.push(k); t.bonus = computeBonus(t, ctx.items); }
    checkKingdom(c, ctx, t);
  } else {
    v.soldiers = Math.max(0, v.soldiers - u.str * 0.4);
    v.pop = Math.max(1, v.pop - u.str * 0.1);
    t.stats.lost++; o.stats.won++;
    ctx.hist(`${v.name} milik ${titleOf(o)} bertahan dari serangan ${titleOf(t)}.`, 'perang');
  }
}

// ─────────────────────────────── daily decisions
function neighbours(c: Civ, t: Tribe): Tribe[] {
  const mine = villagesOf(c, t.id);
  return c.tribes.filter((o) => o.alive && o.id !== t.id && villagesOf(c, o.id).some((v) => mine.some((m) => Math.hypot(m.x - v.x, m.y - v.y) < 34)));
}
function checkKingdom(c: Civ, ctx: CivCtx, t: Tribe) {
  const n = villagesOf(c, t.id).length;
  if (!t.kingdom && n >= 3) { t.kingdom = true; ctx.hist(`Suku ${t.name} bersatu menjadi Kerajaan ${t.name}. Raja pertamanya ${t.leader.name}.`, 'kerajaan'); }
  else if (t.kingdom && n <= 1) { t.kingdom = false; ctx.hist(`Kerajaan ${t.name} menyusut kembali menjadi suku.`, 'kerajaan'); }
}

function daily(c: Civ, ctx: CivCtx) {
  const rng = ctx.rng;
  for (const t of c.tribes) {
    if (!t.alive) continue;
    const vs = villagesOf(c, t.id);
    if (!vs.length) { fallTribe(c, ctx, t); continue; }
    const vars = tribeVars(c, t, ctx.season);
    const wt = weights(t, vars);
    const pop = vars.penduduk;
    t.stats.peak = Math.max(t.stats.peak, Math.round(pop));
    // leaders age and die; succession may tear a kingdom apart
    t.leader.age++;
    if (t.leader.age > t.leader.life) {
      const old = t.leader;
      t.leader = newLeader(rng);
      ctx.hist(`${old.name}, pemimpin ${titleOf(t)}, wafat. ${t.leader.name} (${leaderTraits(t.leader).join(', ')}) menggantikannya.`, 'pemimpin');
      if (vs.length >= 4 && rng.chance(0.35 + (1 - t.leader.bijak) * 0.3)) splitTribe(c, ctx, t);
    }
    // research: combine two known materials. Results come from the world's alchemy, not from a list.
    const cost = 6 + t.stats.inventions * 1.6;
    if (t.research >= cost && t.known.length >= 2) {
      t.research -= cost;
      for (let k = 0; k < 6; k++) {
        const a = rng.pick(t.known), b = rng.pick(t.known);
        const key = pairKey(a, b);
        if (t.tried.includes(key)) continue;
        t.tried.push(key); if (t.tried.length > 400) t.tried.shift();
        const d = combine(ctx.items, ctx.seed, a, b);
        if (!d) break;
        if (t.known.includes(d.id)) break;
        t.known.push(d.id);
        t.stats.inventions++;
        if (!d.by) d.by = titleOf(t);
        t.bonus = computeBonus(t, ctx.items);
        ctx.hist(`${titleOf(t)} menemukan ${d.name} dari ${ctx.items[a].name} + ${ctx.items[b].name} (${describe(d)}).`, 'penemuan');
        if (d.tier > t.tier && (d.kind === 'bahan' || d.kind === 'senjata' || d.kind === 'alat')) {
          t.tier = d.tier; t.era = `Zaman ${d.name}`;
          ctx.hist(`${titleOf(t)} memasuki ${t.era}.`, 'zaman');
        }
        if (d.kind === 'bahan' && t.bonus.boat === d.name) ctx.hist(`${titleOf(t)} membuat perahu dari ${d.name}. Kini mereka bisa menyeberangi air.`, 'penemuan');
        break;
      }
    }
    // livestock: a gentle species seen in their land can be kept
    if (!t.livestock && rng.chance(0.15)) {
      const an = ctx.fauna.animals.find((a) => !a.tame && a.g.temper < 0.15 && a.g.product > 0.4 && vs.some((v) => c.terr[idx(Math.floor(a.x), Math.floor(a.y))] === v.id));
      if (an) { t.livestock = an.sp; ctx.hist(`${titleOf(t)} mulai beternak ${ctx.fauna.species[an.sp]?.name ?? 'hewan'}.`, 'hewan'); }
    }
    if (t.livestock) for (const v of vs) v.food += 1.2 + v.pop * 0.04;
    // expansion: send settlers to a good new site
    const biggest = [...vs].sort((a, b) => b.pop - a.pop)[0];
    if (biggest.pop >= 16 && wt.perluas > 0.5 && vs.length < 2 + Math.round(t.culture.ekspansi * 9) && rng.chance(0.3 + wt.perluas * 0.2) && !c.units.some((u) => u.tribe === t.id && u.kind === 'perantau')) {
      const site = findSite(ctx.world, c, rng, biggest.x, biggest.y, 11, t.bonus.boat ? 34 : 24, ctx.home);
      if (site) {
        const n = Math.round(biggest.pop * 0.3);
        const u = sendUnit(c, ctx, t, biggest, 'perantau', site.x, site.y, 0, 0, n);
        if (u) biggest.pop -= n;
      }
    }
    // trade with friendly neighbours
    const nb = neighbours(c, t);
    if (wt.dagang > 0.4 && rng.chance(0.25 + t.culture.dagang * 0.4)) {
      const partners = nb.filter((o) => rel(t, o) > -10 && !t.wars.includes(o.id));
      const targets = partners.length ? villagesOf(c, rng.pick(partners).id) : vs.length > 1 ? vs : [];
      if (targets.length) {
        const from = rng.pick(vs), to = rng.pick(targets);
        if (from !== to && !c.units.some((u) => u.from === from.id && u.kind === 'pedagang')) sendUnit(c, ctx, t, from, 'pedagang', Math.floor(to.x), Math.floor(to.y), to.id, Math.round(1 + t.culture.dagang * 4), 0);
      }
    }
    // diplomacy
    for (const o of nb) {
      let d = -0.6 * (t.culture.agresi + o.culture.agresi) + (0.35 - cultureDist(t.culture, o.culture)) * 3;
      if (t.faith && t.faith === o.faith) d += 1.5; else if (t.faith && o.faith) d -= 1;
      if (t.leader.serakah > 0.7) d -= 1;
      addRel(t, o, d * 0.5);
    }
    for (const id of Object.keys(t.rel)) t.rel[id] *= 0.985;
    // war
    if (!t.wars.length && rng.chance(Math.max(0, wt.serang) * 0.22)) {
      const target = nb.filter((o) => rel(t, o) < -25 && !t.allies.includes(o.id)).sort((a, b) => rel(t, a) - rel(t, b))[0];
      if (target && powerOf(c, t) > powerOf(c, target) * (1.25 - t.leader.berani * 0.4)) declareWar(c, ctx, t, target);
    }
    for (const e of [...t.wars]) {
      const o = tribeOf(c, e);
      if (!o || !o.alive) { t.wars = t.wars.filter((x) => x !== e); continue; }
      // send an army from the strongest village to the nearest enemy village
      if (!c.units.some((u) => u.tribe === t.id && u.kind === 'tentara') && rng.chance(0.55)) {
        const from = [...vs].sort((a, b) => b.soldiers - a.soldiers)[0];
        const targets = villagesOf(c, o.id).sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y));
        if (from.soldiers >= 3 && targets.length) {
          const str = from.soldiers * 0.75;
          const u = sendUnit(c, ctx, t, from, 'tentara', Math.floor(targets[0].x), Math.floor(targets[0].y), targets[0].id, str, 0);
          if (u) { from.soldiers -= str; from.pop -= str * 0.3; }
        }
      }
      // peace when tired of war
      const tired = (t.tired[o.id] ?? 0) + (o.tired[t.id] ?? 0);
      if (tired > 40 + t.culture.agresi * 40 || rng.chance(Math.max(0, wt.damai) * 0.05)) makePeace(c, ctx, t, o);
    }
    for (const id of Object.keys(t.tired)) t.tired[id] *= 0.97;
    // alliances and unions
    for (const o of nb) {
      if (t.allies.includes(o.id) || t.wars.includes(o.id)) continue;
      if (rel(t, o) > 55 && rel(o, t) > 55 && rng.chance(0.2)) {
        t.allies.push(o.id); o.allies.push(t.id);
        ctx.hist(`${titleOf(t)} dan ${titleOf(o)} bersekutu.`, 'aliansi');
      }
    }
    for (const id of [...t.allies]) {
      const o = tribeOf(c, id);
      if (!o || !o.alive) { t.allies = t.allies.filter((x) => x !== id); continue; }
      if (rel(t, o) < 20) { t.allies = t.allies.filter((x) => x !== id); o.allies = o.allies.filter((x) => x !== t.id); ctx.hist(`Persekutuan ${titleOf(t)} dan ${titleOf(o)} berakhir.`, 'aliansi'); continue; }
      const small = popOf(c, o.id) < popOf(c, t.id) * 0.45;
      if (small && rel(t, o) > 85 && cultureDist(t.culture, o.culture) < 0.25 && rng.chance(0.08)) unite(c, ctx, t, o);
    }
    // a big unhappy kingdom may break apart
    if (vs.length >= 5 && rng.chance(0.015 + (1 - vs.reduce((n, v) => n + v.happy, 0) / vs.length) * 0.03)) splitTribe(c, ctx, t);
    // laws evolve: test a changed law code for a few days, keep it if the tribe does better
    if (ctx.tick - t.eraStart >= 2400 * 3) evolveLaw(c, ctx, t);
  }
}
export function declareWar(c: Civ, ctx: CivCtx, t: Tribe, o: Tribe, why = '') {
  if (t.wars.includes(o.id)) return;
  t.wars.push(o.id); o.wars.push(t.id);
  t.allies = t.allies.filter((x) => x !== o.id); o.allies = o.allies.filter((x) => x !== t.id);
  addRel(t, o, -30);
  ctx.hist(`${titleOf(t)} menyatakan perang terhadap ${titleOf(o)}${why}.`, 'perang');
  // allies are drawn in
  for (const a of o.allies) { const x = tribeOf(c, a); if (x && x.alive && !x.wars.includes(t.id) && x.id !== t.id) { x.wars.push(t.id); t.wars.push(x.id); ctx.hist(`${titleOf(x)} membela sekutunya ${titleOf(o)}.`, 'perang'); } }
}
export function makePeace(c: Civ, ctx: CivCtx, t: Tribe, o: Tribe) {
  t.wars = t.wars.filter((x) => x !== o.id); o.wars = o.wars.filter((x) => x !== t.id);
  t.tired[o.id] = 0; o.tired[t.id] = 0;
  t.rel[o.id] = Math.max(rel(t, o), -10); o.rel[t.id] = Math.max(rel(o, t), -10);
  c.units = c.units.filter((u) => !(u.kind === 'tentara' && ((u.tribe === t.id && villageTribe(c, u.to) === o.id) || (u.tribe === o.id && villageTribe(c, u.to) === t.id))));
  ctx.hist(`${titleOf(t)} dan ${titleOf(o)} berdamai.`, 'damai');
}
const villageTribe = (c: Civ, id: number) => c.villages.find((v) => v.id === id)?.tribe;
function unite(c: Civ, ctx: CivCtx, big: Tribe, small: Tribe) {
  for (const v of villagesOf(c, small.id)) { v.tribe = big.id; v.capital = false; }
  big.known = [...new Set([...big.known, ...small.known])];
  big.policy = crossPolicy(big.best, small.best, ctx.rng); big.best = big.policy; big.bestRate = -Infinity;
  big.bonus = computeBonus(big, ctx.items);
  small.alive = false;
  for (const o of c.tribes) { o.wars = o.wars.filter((x) => x !== small.id); o.allies = o.allies.filter((x) => x !== small.id); }
  ctx.hist(`${titleOf(small)} bersatu secara damai dengan ${titleOf(big)}. Hukum dan ilmu mereka digabung.`, 'bersatu');
  checkKingdom(c, ctx, big);
}
function splitTribe(c: Civ, ctx: CivCtx, t: Tribe) {
  const vs = villagesOf(c, t.id);
  const cap = vs.find((v) => v.capital) ?? vs[0];
  const far = vs.filter((v) => v !== cap).sort((a, b) => Math.hypot(b.x - cap.x, b.y - cap.y) - Math.hypot(a.x - cap.x, a.y - cap.y));
  const take = far.slice(0, Math.max(1, Math.floor(far.length / 2)));
  if (!take.length) return;
  const rng = ctx.rng;
  const nt = foundTribeFrom(c, ctx, t, take);
  ctx.hist(`${titleOf(t)} terpecah. ${take.map((v) => v.name).join(', ')} memisahkan diri menjadi ${titleOf(nt)}.`, 'pecah');
  if (rng.chance(0.5 + t.culture.agresi * 0.3)) declareWar(c, ctx, t, nt, ' untuk merebut kembali wilayahnya');
  checkKingdom(c, ctx, t); checkKingdom(c, ctx, nt);
}
function foundTribeFrom(c: Civ, ctx: CivCtx, parent: Tribe, take: Village[]): Tribe {
  const rng = ctx.rng;
  const names = new Set(c.tribes.map((t) => t.name));
  let name = makeName(rng); while (names.has(name)) name = makeName(rng);
  const culture = mutateCulture(parent.culture, rng, 0.5);
  const policy = mutatePolicy(parent.best, rng).p;
  const t: Tribe = {
    ...JSON.parse(JSON.stringify(parent)), id: c.nextId++, name, hue: (parent.hue + 60 + rng.int(240)) % 360, born: ctx.day, founder: parent.name, parent: parent.id,
    culture, leader: newLeader(rng), policy, best: policy, bestRate: -Infinity, trial: false, eraStart: ctx.tick, scoreStart: 0, changes: 0,
    kingdom: false, rel: {}, wars: [], allies: [], tired: {}, stats: { won: 0, lost: 0, inventions: 0, peak: 0, captured: 0 }, lawLog: [],
  } as Tribe;
  if (rng.chance(0.4)) t.faith = null;
  for (const o of c.tribes) if (o.alive) { const r0 = o.id === parent.id ? -40 : rel(parent, o); t.rel[o.id] = r0; o.rel[t.id] = r0; }
  c.tribes.push(t);
  for (const v of take) { v.tribe = t.id; v.capital = false; }
  take[0].capital = true;
  return t;
}
function evolveLaw(c: Civ, ctx: CivCtx, t: Tribe) {
  const rng = ctx.rng;
  const sc = score(c, t);
  const rate = sc - t.scoreStart;
  if (t.trial) {
    // the world changes as a tribe grows, so a law only needs to do about as well as the last period
    if (rate >= t.bestRate - 0.03 - Math.abs(t.bestRate) * 0.08) {
      t.best = { ...t.policy, v: t.best.v + 1 };
      t.policy = t.best;
      t.bestRate = rate;
      t.changes++;
      const txt = t.lawLog.length ? t.lawLog[t.lawLog.length - 1].text : '';
      ctx.hist(`${titleOf(t)} mengesahkan hukum v${t.best.v}: ${txt}.`, 'hukum');
    } else {
      t.policy = t.best;
      if (t.lawLog.length) t.lawLog[t.lawLog.length - 1].text += ' (ditolak)';
    }
    t.trial = false;
  } else {
    t.bestRate = rate;
    if (rng.chance(0.65)) {
      const { p, why } = mutatePolicy(t.best, rng);
      t.policy = p; t.trial = true;
      t.lawLog.push({ v: t.best.v, day: ctx.day, text: why });
      if (t.lawLog.length > 20) t.lawLog.shift();
    }
  }
  t.eraStart = ctx.tick; t.scoreStart = sc;
}

// ─────────────────────────────── god interactions
export function villageAt(c: Civ, x: number, y: number, r = 1.6): Village | null {
  let best: Village | null = null, bd = r;
  for (const v of c.villages) { const d = Math.hypot(v.x - x, v.y - y); if (d < bd) { bd = d; best = v; } }
  if (best) return best;
  const i = inb(Math.floor(x), Math.floor(y)) ? c.terr[idx(Math.floor(x), Math.floor(y))] : 0;
  return i ? c.villages.find((v) => v.id === i) ?? null : null;
}
export function unitAt(c: Civ, x: number, y: number, r = 1.2): Unit | null {
  let best: Unit | null = null, bd = r;
  for (const u of c.units) { const d = Math.hypot(u.x - x, u.y - y); if (d < bd) { bd = d; best = u; } }
  return best;
}
export function nearestOtherTribe(c: Civ, t: Tribe): Tribe | null {
  const mine = villagesOf(c, t.id);
  let best: Tribe | null = null, bd = Infinity;
  for (const o of c.tribes) {
    if (!o.alive || o.id === t.id) continue;
    for (const v of villagesOf(c, o.id)) for (const m of mine) { const d = Math.hypot(m.x - v.x, m.y - v.y); if (d < bd) { bd = d; best = o; } }
  }
  return best;
}
/** A tribe witnesses a god act; if it has no faith yet, it may start worshipping that power. */
export function witness(c: Civ, ctx: CivCtx, x: number, y: number, r: number, deity: string, mood: number) {
  for (const v of c.villages) {
    if (Math.hypot(v.x - x, v.y - y) > r + 6) continue;
    const t = tribeOf(c, v.tribe);
    if (!t) continue;
    v.happy = Math.max(0, Math.min(1, v.happy + mood * 0.2));
    if (!t.faith && ctx.rng.chance(0.25 + t.culture.iman * 0.6)) {
      t.faith = deity;
      ctx.hist(`${titleOf(t)} mulai memuja ${deity}.`, 'tuhan');
    }
  }
}
export { villagesOf, tribeOf };
