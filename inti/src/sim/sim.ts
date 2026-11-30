import { Rng } from './rng';
import { SENSOR_RANGE } from './dsl';
import {
  CX, CY, H, OBJ_AMT, OBJ_NAME, OBJ_TYPES, OBJ_YIELD, W, findPath, genWorld, idx, inb, walkable, G, GROUND, isBlocked, isWater,
  type ObjType, type StructType, type World,
} from './world';
import { combine, describe, deviceEffects, initItems, pairKey, propText, type ItemDef } from './items';
import {
  ACTIONS, SENSORS, crossover, defaultParams, emptyProgram, evalExpr, makeEnv, mutate, printProgram, printRule, randCond,
  type ActName, type Expr, type Hints, type Program, type Rule,
} from './dsl';
import {
  MEANING_GLOSS, newRel, adopt, coin, drift, feel, interpret, mutatePsy, newSoul, orderTokens, paramsFromPsy, reinforce, relAdd,
  titleOf, topWord, understanding, weaken, wordFor, type Goal, type GoalKind, type Lex, type Psy, type Soul, type Utter,
} from './social';
import { farmCells, houseCenter, initialBlueprint, placePen, planTiles, redesign, type Blueprint } from './blueprint';
import {
  PRODUCT, childGenome, genFauna, inRect, speciate, stepFauna, traits, type Animal, type Fauna,
} from './fauna';
import { CIV_TICK, YEAR_DAYS, SEASONS, findSite, foundTribe, newCiv, stepCiv, forgetVillageCache, type Civ, type CivCtx, type Hist } from './civ';
import { newNature, rainAt, stepNature, type Nature, type NatureEnv } from './nature';

export const DAY = 2400;
export const EPOCH = DAY / 4;
export type Role = 'penjelajah' | 'pengumpul' | 'pembangun' | 'peneliti' | 'pemburu' | 'peternak';
export const ROLE_ACTS: Record<Role, ActName[]> = {
  penjelajah: ['jelajah', 'kumpul kristal'],
  pengumpul: ['kumpul pohon', 'kumpul batu', 'kumpul serat', 'kumpul buah', 'kumpul liat', 'simpan'],
  pembangun: ['bangun', 'tanam', 'buat'],
  peneliti: ['eksperimen', 'baca', 'buat'],
  pemburu: ['buru', 'buat'],
  peternak: ['jinakkan', 'ternak', 'tanam'],
};

export type FactKind = 'alam' | 'resep' | 'gagal' | 'alat' | 'rumah' | 'kode' | 'peta' | 'diri' | 'cipta' | 'buru' | 'ternak' | 'hewan';
export interface Fact { id: string; text: string; kind: FactKind; day: number; by: string }

export interface Mind {
  facts: Record<string, Fact>;
  q: Record<string, number[]>;
  n: Record<string, number[]>;
  tried: Record<string, string>;
  champion: Program;
  program: Program;
  epoch: { r: number; n: number; trial: boolean; start: number; why: string };
  history: { v: number; text: string; day: number; why: string; by: string }[];
  decisions: number;
  seqs: { steps: ActName[]; score: number }[];
  hunt: Record<string, Record<string, { n: number; w: number }>>;
}

export type TaskAct = ActName | 'pulang';
export interface Task { act: TaskAct; tx: number; ty: number; path: number[]; phase: 'move' | 'work'; timer: number; dur: number; data: Record<string, any>; why: string }
interface Pending { s: string; a: number; k: number; t: number; facts: number; start: number; bonus: number; gp?: number; gk?: string }

export interface Agent {
  id: number; name: string; x: number; y: number; hue: number;
  clone: boolean; parent: number; role: Role | null; born: number;
  kenyang: number; tenaga: number;
  inv: Record<string, number>;
  task: Task | null;
  pending: Pending | null;
  mind: Mind;
  merging: boolean;
  fx: number;
  lastR: number;
  queue: ActName[];
  recent: { act: ActName; r: number }[];
  resident: boolean;
  hurt: number;
  /** Only an Inti (a root) has a soul; its clones act on their root's personality, feelings and language. */
  soul?: Soul;
  /** How loyal a clone is to the Inti it came from. A clone with none left may defect and become an Inti itself. */
  loyal: number;
  say: { text: string; gloss: string; until: number; tone: string } | null;
  /** Set while acting on a rule another Inti planted: whose bidding it is doing. */
  serving: number;
}

export interface LogEntry { t: number; who: string; text: string; kind: string }

export interface State {
  v: number;
  seed: number;
  tick: number;
  rng: number;
  world: World;
  items: Record<string, ItemDef>;
  chest: Record<string, number>;
  bp: Blueprint;
  agents: Agent[];
  nextId: number;
  log: LogEntry[];
  stats: { splits: number; merges: number; experiments: number; built: number; gathered: number; maxClones: number; versions: number; hunts: number; tamed: number; bred: number };
  cooldown: number;
  fauna: Fauna;
  civ: Civ;
  nature: Nature;
  hist: Hist[];
  talk: Utter[];
}

const GREEK = ['α', 'β', 'γ', 'δ', 'ε', 'ζ', 'η', 'θ', 'κ', 'λ', 'μ', 'σ', 'φ', 'ψ', 'ω'];
const SPEED = 0.09;

let R = new Rng(1);
const rngOf = (s: State) => { R.s = s.rng; return R; };
const saveRng = (s: State) => { s.rng = R.s; };

export const hour = (s: State) => ((s.tick % DAY) / DAY) * 24;
export const dayOf = (s: State) => Math.floor(s.tick / DAY) + 1;
export const isNight = (s: State) => { const h = hour(s); return h >= 20 || h < 6; };
/** The eldest Inti still in the world (used for the shared house and for things that belong to all of them). */
export const core = (s: State) => s.agents.find((a) => !a.clone)!;
export const roots = (s: State) => s.agents.filter((a) => !a.clone);
/** The Inti a body belongs to: itself, or the Inti a clone currently serves. */
export function rootOf(s: State, a: Agent): Agent {
  if (!a.clone) return a;
  return s.agents.find((b) => b.id === a.parent && !b.clone) ?? core(s);
}
export const soulOf = (s: State, a: Agent): Soul => rootOf(s, a).soul!;
export const clonesOf = (s: State, r: Agent) => s.agents.filter((b) => b.clone && b.parent === r.id);

function newMind(psy?: Psy, rng?: Rng): Mind {
  const champion = emptyProgram();
  const cmp = (name: string, op: '<' | '>', v: number): Expr => ({ k: 'cmp', op, a: { k: 'var', name }, b: { k: 'num', v } });
  champion.rules = [
    { when: cmp('kenyang', '<', 25), act: 'makan' },
    { when: cmp('tenaga', '<', 18), act: 'tidur' },
  ];
  if (psy && rng) {
    // a different way of thinking from birth: its parameters follow its character, plus one hunch of its own
    champion.params = { ...defaultParams(), ...paramsFromPsy(psy) };
    champion.rules.push({ when: randCond(rng, [...SENSORS]), act: rng.pick(ACTIONS) });
    champion.author = 'bawaan';
  }
  return {
    facts: {}, q: {}, n: {}, tried: {}, champion, program: champion,
    epoch: { r: 0, n: 0, trial: false, start: 0, why: '' },
    history: [{ v: 1, text: printProgram(champion), day: 1, why: 'naluri bawaan', by: 'lahir' }],
    decisions: 0, seqs: [], hunt: {},
  };
}

export const START_ROOTS = 4;
export const MAX_ROOTS = 7;
export function newGame(seed = (Math.random() * 1e9) | 0): State {
  R = new Rng(seed);
  const world = genWorld(R);
  const s: State = {
    v: 5, seed, tick: Math.round(DAY * (7 / 24)), rng: R.s, world, items: initItems(), chest: {},
    bp: initialBlueprint(), agents: [], nextId: 1, log: [],
    stats: { splits: 0, merges: 0, experiments: 0, built: 0, gathered: 0, maxClones: 1, versions: 1, hunts: 0, tamed: 0, bred: 0 },
    cooldown: 0, fauna: genFauna(world, R, 1), civ: newCiv(), nature: newNature(), hist: [], talk: [],
  };
  const hue0 = R.int(360);
  for (let k = 0; k < START_ROOTS; k++) {
    const ang = (k / START_ROOTS) * Math.PI * 2;
    let x = CX + 0.5 + Math.round(Math.cos(ang) * 2), y = CY + 0.5 + Math.round(Math.sin(ang) * 2);
    if (!walkable(world, Math.floor(x), Math.floor(y))) { x = CX + 0.5; y = CY + 0.5; }
    makeRoot(s, R, x, y, (hue0 + k * (360 / START_ROOTS)) % 360);
  }
  const names = roots(s).map((a) => a.name).join(', ');
  hist(s, `Dunia tercipta. Di tengah benua, ${START_ROOTS} Inti membuka mata bersamaan: ${names}. Mereka tidak punya bahasa yang sama.`, 'zaman');
  log(s, 'Dunia', `${names} lahir. Masing-masing punya watak dan cara berpikir sendiri, dan belum tahu apa-apa.`, 'big');
  saveRng(s);
  return s;
}

/** A new Inti: its own character, its own way of thinking, its own sounds. It names itself in its own language. */
function makeRoot(s: State, rng: Rng, x: number, y: number, hue: number, opts: { psy?: Psy; lex?: Lex; mind?: Mind; from?: string } = {}): Agent {
  const soul = newSoul(rng, opts.psy, opts.lex, opts.from);
  const taken = new Set(roots(s).map((a) => a.name.toLowerCase()));
  let self = wordFor(soul.lex, 'aku', rng);
  for (let k = 0; k < 8 && (taken.has(self) || self.length < 3); k++) { soul.lex.m['aku'] = []; self = wordFor(soul.lex, 'aku', rng) + (k > 3 ? coin(soul.lex, rng, 1) : ''); }
  const a: Agent = {
    id: s.nextId++, name: cap(self), x, y, hue, clone: false, parent: 0, role: null, born: s.tick,
    kenyang: 80, tenaga: 90, inv: {}, task: null, pending: null, mind: opts.mind ?? newMind(soul.psy, rng), merging: false, fx: 1, lastR: 0, queue: [], recent: [],
    resident: false, hurt: 0, soul, loyal: 1, say: null, serving: 0,
  };
  // it also has a word for its own name, so others can learn to call it
  soul.lex.m[`@${a.id}`] = [{ w: self, s: 3 }];
  s.agents.push(a);
  reveal(s, a, 5);
  return a;
}

export function log(s: State, who: string, text: string, kind = 'info') {
  s.log.push({ t: s.tick, who, text, kind });
  if (s.log.length > 300) s.log.splice(0, s.log.length - 300);
}

// ───────────────────────── helpers
const cellOf = (a: Agent) => idx(Math.floor(a.x), Math.floor(a.y));
const count = (a: Agent, s: State, id: string) => (a.inv[id] || 0) + (s.chest[id] || 0);
const factCount = (m: Mind) => Object.keys(m.facts).length;
function addInv(inv: Record<string, number>, id: string, n: number) {
  inv[id] = (inv[id] || 0) + n;
  if (inv[id] <= 0) delete inv[id];
}
function take(a: Agent, s: State, id: string, n: number): boolean {
  if (count(a, s, id) < n) return false;
  const fromInv = Math.min(a.inv[id] || 0, n);
  addInv(a.inv, id, -fromInv);
  if (n - fromInv > 0) addInv(s.chest, id, -(n - fromInv));
  return true;
}
function hasStruct(s: State, t: StructType): number[] {
  const out: number[] = [];
  s.world.st.forEach((x, i) => { if (x && x.t === t) out.push(i); });
  return out;
}

function learn(s: State, a: Agent, id: string, text: string, kind: FactKind, quiet = false): boolean {
  if (a.mind.facts[id]) return false;
  a.mind.facts[id] = { id, text, kind, day: dayOf(s), by: a.name };
  if (kind !== 'gagal' && !quiet) log(s, a.name, text, kind === 'resep' || kind === 'peta' ? 'learn' : 'info');
  return true;
}

function reveal(s: State, a: Agent, r = 3.5) {
  const x0 = Math.floor(a.x), y0 = Math.floor(a.y);
  const rr = Math.ceil(r);
  for (let dy = -rr; dy <= rr; dy++) for (let dx = -rr; dx <= rr; dx++) {
    const x = x0 + dx, y = y0 + dy;
    if (!inb(x, y) || dx * dx + dy * dy > r * r) continue;
    const i = idx(x, y);
    if (s.world.seen[i]) continue;
    s.world.seen[i] = 1;
    const o = s.world.obj[i];
    if (o) learn(s, a, `lihat:${o.t}`, `Menemukan ${OBJ_NAME[o.t]} untuk pertama kali.`, 'peta');
    if (isWater(s.world.ground[i])) learn(s, a, 'lihat:air', 'Menemukan air. Air tidak bisa diseberangi.', 'peta');
  }
}

/** Everything Inti can perceive, by name. Any discovered item is also a name it can reason about. */
export function senseVar(s: State, a: Agent, name: string): number {
  switch (name) {
    case 'kenyang': return Math.round(a.kenyang);
    case 'tenaga': return Math.round(a.tenaga);
    case 'jam': return Math.floor(hour(s));
    case 'malam': return isNight(s) ? 1 : 0;
    case 'ilmu': return factCount(a.mind);
    case 'klon': return clonesOf(s, rootOf(s, a)).length;
    case 'barang': return Object.values(a.inv).reduce((x, y) => x + y, 0);
    case 'penemuan': return Object.values(a.mind.tried).filter(Boolean).length;
    case 'hari': return dayOf(s);
    case 'terang': return litAt(s, a.x, a.y) ? 1 : 0;
    case 'hewan': return s.fauna.animals.filter((x) => !x.tame && s.world.seen[idx(Math.floor(x.x), Math.floor(x.y))]).length;
    case 'ternak': return s.fauna.animals.filter((x) => x.tame).length;
    case 'warga': return s.agents.filter((x) => x.resident).length;
    case 'senjata': return bestWeapon(s, a).power;
    case 'teman': case 'musuh': {
      const so = soulOf(s, a), me = rootOf(s, a).id;
      return roots(s).filter((r) => r.id !== me && (name === 'teman' ? (so.rel[r.id]?.suka ?? 0) > 0.3 : (so.rel[r.id]?.dendam ?? 0) > 0.4)).length;
    }
    case 'dekat': { const o = nearestOther(s, a); return o ? Math.min(30, Math.round(Math.hypot(o.x - a.x, o.y - a.y))) : 30; }
    case 'marah': case 'senang': case 'takut': case 'bosan': return Math.round(soulOf(s, a).mood[name] * 10);
    case 'paham': {
      const me = rootOf(s, a), o = roots(s).filter((r) => r !== me);
      return o.length ? Math.round((o.reduce((n, r) => n + understanding(r.soul!.lex, me.soul!.lex), 0) / o.length) * 10) : 0;
    }
    case 'dendam': { const so = soulOf(s, a); return Math.round(Math.max(0, ...Object.values(so.rel).map((r) => r.dendam)) * 10); }
  }
  if (s.items[name]) return count(a, s, name);
  const it = itemByName(s, name);
  return it ? count(a, s, it) : 0;
}
let nameIndex: { n: number; map: Map<string, string> } = { n: -1, map: new Map() };
function itemByName(s: State, name: string): string | undefined {
  const keys = Object.keys(s.items);
  if (nameIndex.n !== keys.length) { nameIndex = { n: keys.length, map: new Map(keys.map((k) => [s.items[k].name.toLowerCase(), k])) }; }
  return nameIndex.map.get(name);
}

function stateKey(s: State, a: Agent): string {
  const hb = a.kenyang < 35 ? 0 : a.kenyang < 70 ? 1 : 2;
  const eb = a.tenaga < 30 ? 0 : a.tenaga < 65 ? 1 : 2;
  const mat = count(a, s, 'kayu') + count(a, s, 'batu') >= 4 ? 1 : 0;
  return `${hb}${eb}${isNight(s) ? 1 : 0}${mat}`;
}
function stateExpr(key: string): Expr {
  const c: Expr[] = [];
  const cmp = (name: string, op: '<' | '>', v: number): Expr => ({ k: 'cmp', op, a: { k: 'var', name }, b: { k: 'num', v } });
  const [hb, eb, night, mat] = key.split('').map(Number);
  if (hb === 0) c.push(cmp('kenyang', '<', 35)); else if (hb === 2) c.push(cmp('kenyang', '>', 70));
  if (eb === 0) c.push(cmp('tenaga', '<', 30)); else if (eb === 2) c.push(cmp('tenaga', '>', 65));
  c.push(night ? { k: 'var', name: 'malam' } : { k: 'not', a: { k: 'var', name: 'malam' } });
  if (mat) c.push(cmp('kayu', '>', 2));
  return c.slice(0, 3).reduce((x, y) => ({ k: 'and', a: x, b: y }));
}

/** Turn what experience taught (Q-values, rewarding action sequences, discoveries) into raw material for new code. */
function hints(s: State, m: Mind): Hints {
  const ins: Rule[] = [];
  for (const key of Object.keys(m.q)) {
    const q = m.q[key], n = m.n[key];
    let b = -1, bv = -Infinity, sv = -Infinity;
    q.forEach((v, i) => { if (n[i] < 3) return; if (v > bv) { sv = bv; bv = v; b = i; } else if (v > sv) sv = v; });
    if (b >= 0 && bv > 0.3 && bv - sv > 0.25) ins.push({ when: stateExpr(key), act: ACTIONS[b] });
  }
  const vocab = Object.values(m.tried).filter(Boolean).slice(-10).map((id) => s.items[id]?.name.toLowerCase()).filter(Boolean) as string[];
  return { insights: ins, sequences: m.seqs.map((x) => x.steps), vocab };
}

// ───────────────────────── tools, food, recipes
function toolPower(a: Agent, s: State, t: ObjType): { power: number; id: string | null } {
  let best = 0, id: string | null = null;
  for (const k of Object.keys(a.inv)) {
    const d = s.items[k];
    if (d && d.kind === 'alat' && d.toolFor === t && (d.power || 0) > best) { best = d.power || 0; id = k; }
  }
  return { power: best, id };
}
function bestFood(a: Agent, s: State, invOnly: boolean): string | null {
  let best: string | null = null, bv = 0;
  const pool = invOnly ? a.inv : { ...s.chest, ...a.inv };
  for (const k of Object.keys(pool)) {
    const d = s.items[k];
    if (d && d.kind === 'makanan' && (d.food || 0) > bv && count(a, s, k) > 0) { bv = d.food || 0; best = k; }
  }
  return best;
}
function knownRecipes(m: Mind): [string, string, string][] {
  const out: [string, string, string][] = [];
  for (const [k, v] of Object.entries(m.tried)) if (v) { const [x, y] = k.split('+'); out.push([x, y, v]); }
  return out;
}
function usefulRecipe(s: State, a: Agent): [string, string, string] | null {
  const wantMat = s.bp.wallMat !== 'kayu' && jobs(s).some((j) => j.want === 'wall') ? s.bp.wallMat : null;
  let best: [string, string, string] | null = null, bv = 0;
  for (const r of knownRecipes(a.mind)) {
    const [x, y, out] = r;
    const need: Record<string, number> = {};
    need[x] = (need[x] || 0) + 1; need[y] = (need[y] || 0) + 1;
    if (!Object.entries(need).every(([k, n]) => count(a, s, k) >= n)) continue;
    const d = s.items[out];
    if (!d) continue;
    let v = 0;
    if (d.kind === 'alat' && d.toolFor && toolPower(a, s, d.toolFor).power < (d.power || 0)) v = 2 + (d.power || 0);
    else if (d.kind === 'makanan' && a.kenyang < 60 && (d.food || 0) > 30 * 2) v = 1.5;
    else if (out === wantMat) v = 2.5;
    else if (d.kind === 'ilmu' && Object.keys(a.mind.tried).length < 40) v = 0.8;
    else if (d.kind === 'senjata' && (d.power || 0) > bestWeapon(s, a).power) v = 2.2;
    else if (d.kind === 'perangkat' && !devs(s).some((x) => x.d.id === out) && !a.inv[out]) v = 1.8;
    if (v > bv) { bv = v; best = r; }
  }
  return best;
}
function untriedPair(s: State, a: Agent, rng: Rng): [string, string] | null {
  const have = Object.keys({ ...s.chest, ...a.inv }).filter((k) => count(a, s, k) > 0 && s.items[k]?.kind !== 'alat' && s.items[k]?.kind !== 'perangkat' && s.items[k]?.kind !== 'senjata');
  const tools = Object.keys(a.inv).filter((k) => s.items[k]?.kind === 'alat');
  const all = [...have, ...tools];
  const pairs: [string, string][] = [];
  for (let i = 0; i < all.length; i++) for (let j = i; j < all.length; j++) {
    const x = all[i], y = all[j];
    if (x === y && count(a, s, x) < 2) continue;
    if (a.mind.tried[pairKey(x, y)] !== undefined) continue;
    pairs.push([x, y]);
  }
  if (!pairs.length) return null;
  pairs.sort((p, q) => (s.items[q[0]].tier + s.items[q[1]].tier) - (s.items[p[0]].tier + s.items[p[1]].tier));
  return rng.chance(0.5) ? pairs[0] : rng.pick(pairs);
}

// ───────────────────────── building jobs
export interface Job { i: number; want: StructType | null; upgrade: boolean }
let jobsCache: { rev: string; jobs: Job[] } | null = null;
export function jobs(s: State): Job[] {
  const sig = `${s.seed}:${s.bp.rev}:${s.bp.wallMat}:${s.stats.built}:${s.bp.farms}:${s.bp.beds}:${s.bp.chests}`;
  if (jobsCache && jobsCache.rev === sig) return jobsCache.jobs;
  const plan = planTiles(s.bp);
  const out: Job[] = [];
  const order: Record<string, number> = { floor: 0, wall: 1, door: 1, chest: 2, bench: 2, bed: 2, farm: 3, fence: 3 };
  for (const [i, want] of plan) {
    const have = s.world.st[i];
    if (!have || have.t !== want) out.push({ i, want, upgrade: false });
    else if (want === 'wall' && have.mat !== s.bp.wallMat) out.push({ i, want, upgrade: true });
  }
  s.world.st.forEach((st, i) => { if (st && st.t !== 'device' && st.own === undefined && !plan.has(i)) out.push({ i, want: null, upgrade: false }); });
  out.sort((p, q) => (p.want === null ? -1 : (order[p.want] ?? 5) + (p.upgrade ? 4 : 0)) - (q.want === null ? -1 : (order[q.want] ?? 5) + (q.upgrade ? 4 : 0)));
  jobsCache = { rev: sig, jobs: out };
  return out;
}
function cost(s: State, j: Job): Record<string, number> {
  if (j.want === null) return {};
  if (j.upgrade) return { [s.bp.wallMat]: 1 };
  switch (j.want) {
    case 'wall': return s.bp.wallMat === 'kayu' ? { kayu: 1, batu: 1 } : { [s.bp.wallMat]: 1 };
    case 'floor': return { kayu: 1 };
    case 'door': return { kayu: 2 };
    case 'bed': return { kayu: 2, serat: 2 };
    case 'chest': return { kayu: 3 };
    case 'bench': return { kayu: 2, batu: 2 };
    case 'farm': return { serat: 1 };
    case 'device': return {};
    case 'fence': return { kayu: 1 };
    default: return {};
  }
}
/** Call when something outside Inti's own work changes buildings (disasters, god powers). */
export function invalidateJobs() { jobsCache = null; }
const affordable = (s: State, a: Agent, c: Record<string, number>) => Object.entries(c).every(([k, n]) => count(a, s, k) >= n);
function reservedCells(s: State, except: Agent): Set<number> {
  const r = new Set<number>();
  for (const b of s.agents) if (b !== except && b.task && b.task.act === 'bangun') r.add(b.task.data.i);
  return r;
}
function nextJob(s: State, a: Agent): Job | null {
  const res = reservedCells(s, a);
  const all = jobs(s).filter((j) => !res.has(j.i) && affordable(s, a, cost(s, j)));
  if (!all.length) return null;
  const firstPrio = all[0];
  const pr = (j: Job) => (j.want === null ? -1 : j.upgrade ? 9 : j.want === 'floor' ? 0 : j.want === 'farm' || j.want === 'fence' ? 3 : j.want === 'wall' || j.want === 'door' ? 1 : 2);
  const same = all.filter((j) => pr(j) === pr(firstPrio));
  let best = same[0], bd = Infinity;
  for (const j of same) {
    const d = Math.abs((j.i % W) - a.x) + Math.abs(((j.i / W) | 0) - a.y);
    if (d < bd) { bd = d; best = j; }
  }
  return best;
}

// ───────────────────────── targets
function nearestObj(s: State, a: Agent, t: ObjType): number {
  let best = -1, bd = Infinity;
  const taken = new Set(s.agents.filter((b) => b !== a && b.task && b.task.data.obj !== undefined).map((b) => b.task!.data.obj));
  for (let i = 0; i < W * H; i++) {
    const o = s.world.obj[i];
    let ok = !!(o && o.t === t && s.world.seen[i]);
    if (!ok && t === 'bush') { const st = s.world.st[i]; ok = !!(st && st.t === 'farm' && st.crop >= 1); }
    if (!ok || taken.has(i)) continue;
    const d = Math.abs((i % W) + 0.5 - a.x) + Math.abs(((i / W) | 0) + 0.5 - a.y);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
function frontier(s: State, a: Agent, rng: Rng): number {
  let best = -1, bv = Infinity;
  for (let k = 0; k < 160; k++) {
    const i = rng.int(W * H);
    if (s.world.seen[i] || isBlocked(s.world.ground[i])) continue;
    const d = Math.hypot((i % W) - a.x, ((i / W) | 0) - a.y);
    const v = d + rng.next() * 8;
    if (v < bv) { bv = v; best = i; }
  }
  return best;
}
let unexCache = { tick: -1, n: 0, w: null as World | null };
/** Share of the land around home (radius 22) that Inti has not seen yet: curiosity fades as home becomes known. */
let nearCache = { tick: -1, v: 0 };
const nearUnexplored = (s: State) => {
  if (nearCache.tick === s.tick) return nearCache.v;
  const h = houseCenter(s.bp);
  let tot = 0, un = 0;
  for (let y = Math.max(0, Math.floor(h.y) - 22); y < Math.min(H, h.y + 22); y++) for (let x = Math.max(0, Math.floor(h.x) - 22); x < Math.min(W, h.x + 22); x++) {
    const i = idx(x, y);
    if (isBlocked(s.world.ground[i])) continue;
    tot++; if (!s.world.seen[i]) un++;
  }
  nearCache = { tick: s.tick, v: tot ? un / tot : 0 };
  return nearCache.v;
};
const unexplored = (s: State) => {
  if (unexCache.tick === s.tick && unexCache.w === s.world) return unexCache.n;
  const n = s.world.seen.reduce((n, v, i) => n + (v || isBlocked(s.world.ground[i]) ? 0 : 1), 0);
  unexCache = { tick: s.tick, n, w: s.world };
  return n;
};
function nearestStruct(s: State, a: Agent, t: StructType, pred?: (i: number) => boolean): number {
  let best = -1, bd = Infinity;
  for (const i of hasStruct(s, t)) {
    if (pred && !pred(i)) continue;
    const d = Math.abs((i % W) - a.x) + Math.abs(((i / W) | 0) - a.y);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

// ───────────────────────── feasibility + planning
function feasible(s: State, a: Agent, act: ActName): boolean {
  switch (act) {
    case 'makan': return !!bestFood(a, s, false) && a.kenyang < 92;
    case 'tidur': return a.tenaga < 85;
    case 'buru': return a.tenaga > 25 && s.fauna.animals.some((x) => !x.tame && visible(s, x));
    case 'jinakkan': return s.fauna.animals.filter((x) => x.tame).length < 10 && !!bestFood(a, s, false) && s.fauna.animals.some((x) => !x.tame && visible(s, x) && x.g.temper < 0.55);
    case 'ternak': return !!s.bp.pen && penReady(s) && !!bestFood(a, s, false) && breedPair(s) !== null;
    case 'jelajah': return unexplored(s) > 0;
    case 'eksperimen': return Object.keys({ ...s.chest, ...a.inv }).length >= 1 && a.mind.decisions > 3;
    case 'buat': return knownRecipes(a.mind).length > 0;
    case 'bangun': return jobs(s).length > 0;
    case 'simpan': return Object.values(a.inv).reduce((x, y) => x + y, 0) >= 6;
    case 'tanam': return count(a, s, 'buah') > 0 && hasStruct(s, 'farm').some((i) => s.world.st[i]!.crop < 0);
    case 'baca': return Object.keys(a.inv).some((k) => s.items[k]?.kind === 'ilmu');
    case 'pasang': return Object.keys({ ...s.chest, ...a.inv }).some((k) => s.items[k]?.kind === 'perangkat' && count(a, s, k) > 0);
    case 'bicara': return a.tenaga > 12 && (!a.say || a.say.until < s.tick - 40) && others(s, a).length > 0;
    case 'bantu': return (invCount(a) > 0 || a.tenaga > 50) && others(s, a).some((b) => needOf(b) >= 0.2);
    case 'curi': return a.tenaga > 20 && others(s, a).some((b) => invCount(b) > 0);
    case 'serang': return a.tenaga > 30 && others(s, a).length > 0;
    case 'bajak': return a.tenaga > 25 && factCount(a.mind) >= 6 && others(s, a).length > 0;
    case 'rekrut': return a.tenaga > 25 && others(s, a).some((b) => b.clone && !b.resident);
    default: {
      const t = OBJ_TYPES.find((o) => `kumpul ${OBJ_NAME[o]}` === act);
      return !!t;
    }
  }
}

function plan(s: State, a: Agent, act: ActName, rng: Rng): Task | null {
  const mk = (tx: number, ty: number, dur: number, data: Record<string, any> = {}, adjacent = false): Task | null => {
    const path = findPath(s.world, Math.floor(a.x), Math.floor(a.y), tx, ty, adjacent);
    if (!path) return null;
    return { act, tx, ty, path, phase: path.length ? 'move' : 'work', timer: 0, dur, data, why: '' };
  };
  const inPlace = (dur: number, data: Record<string, any> = {}): Task => ({ act, tx: Math.floor(a.x), ty: Math.floor(a.y), path: [], phase: 'work', timer: 0, dur, data, why: '' });
  switch (act) {
    case 'makan': {
      const f = bestFood(a, s, true);
      if (f) return inPlace(15, { food: f });
      const c = nearestStruct(s, a, 'chest');
      const f2 = bestFood(a, s, false);
      if (c < 0 || !f2) return null;
      return mk(c % W, (c / W) | 0, 15, { food: f2 }, true);
    }
    case 'tidur': {
      const taken = new Set(s.agents.filter((b) => b !== a && b.task?.act === 'tidur').map((b) => b.task!.data.bed));
      const bed = nearestStruct(s, a, 'bed', (i) => !taken.has(i));
      if (bed >= 0) { const t = mk(bed % W, (bed / W) | 0, 9999, { bed }); if (t) return t; }
      return inPlace(9999, { bed: -1 });
    }
    case 'jelajah': {
      const f = frontier(s, a, rng);
      if (f < 0) return null;
      return mk(f % W, (f / W) | 0, 5);
    }
    case 'eksperimen': {
      const pair = untriedPair(s, a, rng);
      if (!pair) return null;
      const b = nearestStruct(s, a, 'bench');
      if (b >= 0 && Math.abs((b % W) - a.x) + Math.abs(((b / W) | 0) - a.y) < 14) { const t = mk(b % W, (b / W) | 0, 35, { pair }, true); if (t) return t; }
      return inPlace(60, { pair });
    }
    case 'buat': {
      const r = usefulRecipe(s, a);
      if (!r) return null;
      return inPlace(40, { recipe: r });
    }
    case 'bangun': {
      const j = nextJob(s, a);
      if (!j) return null;
      return mk(j.i % W, (j.i / W) | 0, j.want === null ? 15 : 30, { i: j.i, job: j }, true);
    }
    case 'simpan': {
      const c = nearestStruct(s, a, 'chest');
      if (c >= 0) return mk(c % W, (c / W) | 0, 10, {}, true);
      const h = houseCenter(s.bp);
      return mk(Math.floor(h.x), Math.floor(h.y) + 3, 10, { pile: true }, true);
    }
    case 'tanam': {
      const f = nearestStruct(s, a, 'farm', (i) => s.world.st[i]!.crop < 0);
      if (f < 0) return null;
      return mk(f % W, (f / W) | 0, 20, { i: f });
    }
    case 'buru': {
      const target = huntTarget(s, a);
      if (!target) return null;
      const method = chooseMethod(s, a, target, rng);
      const t = mk(Math.floor(target.x), Math.floor(target.y), 8, { aid: target.id, method, chase: 0 });
      return t;
    }
    case 'jinakkan': {
      let best: Animal | null = null, bd = Infinity;
      for (const x of s.fauna.animals) if (!x.tame && visible(s, x) && x.g.temper < 0.55) { const d = Math.hypot(x.x - a.x, x.y - a.y); if (d < bd) { bd = d; best = x; } }
      if (!best) return null;
      return mk(Math.floor(best.x), Math.floor(best.y), 25, { aid: best.id, chase: 0 });
    }
    case 'ternak': {
      const p = s.bp.pen!;
      return mk(p.x + Math.floor(p.w / 2), p.y + 2, 40, {});
    }
    case 'pasang': {
      const it = Object.keys({ ...s.chest, ...a.inv }).find((k) => s.items[k]?.kind === 'perangkat' && count(a, s, k) > 0);
      const spot = deviceSpot(s, rng);
      if (!it || spot < 0) return null;
      return mk(spot % W, (spot / W) | 0, 30, { item: it, i: spot });
    }
    case 'baca': {
      const it = Object.keys(a.inv).find((k) => s.items[k]?.kind === 'ilmu');
      if (!it) return null;
      return inPlace(30, { item: it });
    }
    case 'bicara': case 'bantu': case 'curi': case 'serang': case 'bajak': case 'rekrut': {
      const b = socialTarget(s, a, act);
      if (!b) return null;
      const dur = { bicara: 30, bantu: 12, curi: 10, serang: 18, bajak: 40, rekrut: 30 }[act];
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1.6) return inPlace(dur, { tid: b.id, chase: 0 });
      return mk(Math.floor(b.x), Math.floor(b.y), dur, { tid: b.id, chase: 0 }, true);
    }
    default: {
      const t = OBJ_TYPES.find((o) => `kumpul ${OBJ_NAME[o]}` === act)!;
      const i = nearestObj(s, a, t);
      if (i < 0) return null;
      const tp = toolPower(a, s, t);
      return mk(i % W, (i / W) | 0, Math.round(30 / (1 + 0.35 * tp.power)), { obj: i, t }, true);
    }
  }
}

// ───────────────────────── decision making
const MAT_OBJ: Record<string, ActName> = { kayu: 'kumpul pohon', batu: 'kumpul batu', serat: 'kumpul serat', liat: 'kumpul liat', buah: 'kumpul buah', kristal: 'kumpul kristal' };

/** What the body and the house currently ask for. Learning (Q) adjusts on top of this. */
function drives(s: State, a: Agent): Partial<Record<ActName, number>> {
  const d: Partial<Record<ActName, number>> = {};
  const night = isNight(s);
  const calm = a.kenyang > 45 && a.tenaga > 35;
  d['makan'] = (100 - a.kenyang) / 40;
  const food = Object.keys({ ...s.chest, ...a.inv }).reduce((n, k) => n + (s.items[k]?.kind === 'makanan' ? count(a, s, k) : 0), 0);
  d['kumpul buah'] = food < 4 ? 0.4 + (100 - a.kenyang) / 60 : 0.1;
  d['tidur'] = ((100 - a.tenaga) / 35) * (night ? 1.6 : 0.6);
  d['jelajah'] = (calm ? 0.3 : 0.1) + 1.4 * nearUnexplored(s);
  d['eksperimen'] = calm ? 1.3 : 0.3;
  d['buat'] = 0.9;
  d['baca'] = 0.8;
  d['tanam'] = 0.8;
  const carried = Object.values(a.inv).reduce((x, y) => x + y, 0);
  d['simpan'] = carried / 14;
  // building: what is affordable now, and what is missing for the next few jobs
  const js = jobs(s).filter((j) => j.want !== null).slice(0, 6);
  if (js.some((j) => affordable(s, a, cost(s, j))) || jobs(s).some((j) => j.want === null)) d['bangun'] = 1.3;
  const need: Record<string, number> = {};
  for (const j of js) for (const [k, n] of Object.entries(cost(s, j))) need[k] = (need[k] || 0) + n;
  for (const [k, n] of Object.entries(need)) {
    const miss = n - count(a, s, k);
    if (miss <= 0) continue;
    const act = MAT_OBJ[k];
    if (act) d[act] = (d[act] || 0) + Math.min(1.5, 0.5 + miss * 0.15);
    else d['buat'] = (d['buat'] || 0) + 0.8;
  }
  if (feasible(s, a, 'pasang')) d['pasang'] = 1.6;
  const unknownSp = Object.keys(s.fauna.species).some((sp) => !a.mind.facts[`buru:${sp}`] && s.fauna.animals.some((x) => x.sp === sp && !x.tame && visible(s, x)));
  d['buru'] = (food < 4 ? 0.9 : 0.25) + (unknownSp && calm ? 0.5 : 0);
  const tameN = s.fauna.animals.filter((x) => x.tame).length;
  d['jinakkan'] = tameN === 0 ? 1.3 : tameN < 4 ? 0.5 : -1.5;
  d['ternak'] = 1.7;
  // living with others: character, feelings and history with each of them
  const so = soulOf(s, a), Ps = so.psy, M = so.mood;
  if (others(s, a).length) {
    const rels = Object.values(so.rel);
    const maxD = Math.max(0, ...rels.map((r) => r.dendam)), maxS = Math.max(0, ...rels.map((r) => r.suka));
    d['bicara'] = 0.45 + Ps.ramah * 0.7 + Ps.penasaran * 0.5 + M.bosan * 0.6 - M.takut * 0.4;
    d['bantu'] = (Ps.ramah * 0.6 + maxS * 0.5 - Ps.rakus * 0.4) * (feasible(s, a, 'bantu') ? 1 : 0);
    d['curi'] = (Ps.licik * 0.6 + Ps.rakus * 0.5) * (0.3 + maxD) + (a.kenyang < 30 && food < 1 ? Ps.rakus : 0) - Ps.ramah * 0.4;
    d['serang'] = M.marah * (0.5 + Ps.berani) * 1.2 + maxD * Ps.emosi - M.takut * 0.8 - 0.3;
    d['bajak'] = (Ps.licik * 0.5 + Ps.ambisi * 0.5) * (0.15 + maxD);
    d['rekrut'] = Ps.ambisi * 0.5 * (clonesOf(s, rootOf(s, a)).length < cloneCap(s, rootOf(s, a)) ? 1 : 0) + maxD * 0.3;
  }
  // its own goal: a small prior for social goals, then whatever it has learned moves that goal
  const g = so.goal;
  if (g) {
    if (g.kind === 'berteman') { d['bicara'] = (d['bicara'] || 0) + 0.6; d['bantu'] = (d['bantu'] || 0) + 0.6; }
    if (g.kind === 'balas') { d['serang'] = (d['serang'] || 0) + 0.5; d['curi'] = (d['curi'] || 0) + 0.4; d['bajak'] = (d['bajak'] || 0) + 0.4; }
    if (g.kind === 'kuasai') d['rekrut'] = (d['rekrut'] || 0) + 0.7;
    if (g.kind === 'ajar' || g.kind === 'bahasa') d['bicara'] = (d['bicara'] || 0) + 0.8;
    const L = so.links[goalKey(g)];
    if (L) for (const [k, v] of Object.entries(L)) d[k as ActName] = (d[k as ActName] || 0) + Math.max(-1, Math.min(2.5, v)) * 0.6;
  }
  if (night && !litAt(s, a.x, a.y)) for (const k of Object.keys(d) as ActName[]) if (k !== 'tidur' && k !== 'makan') d[k]! *= 0.6;
  // Inti's own code can re-weight every drive (ATUR w_*)
  const P = a.mind.program.params;
  const W_: Record<string, string> = {
    makan: 'w_makan', tidur: 'w_tidur', bangun: 'w_bangun', tanam: 'w_bangun', simpan: 'w_kumpul', jelajah: 'w_jelajah',
    eksperimen: 'w_ilmu', baca: 'w_ilmu', buat: 'w_cipta', pasang: 'w_cipta', buru: 'w_buru', jinakkan: 'w_ternak', ternak: 'w_ternak',
    bicara: 'w_sosial', bantu: 'w_sosial', curi: 'w_jahat', serang: 'w_jahat', bajak: 'w_jahat', rekrut: 'w_jahat',
  };
  for (const k of Object.keys(d) as ActName[]) d[k]! *= P[k.startsWith('kumpul') ? 'w_kumpul' : W_[k]] ?? 1;
  return d;
}


function qRow(m: Mind, key: string) {
  if (!m.q[key]) { m.q[key] = new Array(ACTIONS.length).fill(0); m.n[key] = new Array(ACTIONS.length).fill(0); }
  return { q: m.q[key], n: m.n[key] };
}

function decide(s: State, a: Agent) {
  const rng = rngOf(s);
  const m = a.mind;
  const key = stateKey(s, a);
  let task: Task | null = null;
  let why = '';
  // 0. reflexes (not editable): keep the body alive
  if (a.kenyang < 15) {
    for (const act of ['makan', 'kumpul buah'] as ActName[]) {
      if (feasible(s, a, act) && (task = plan(s, a, act, rng))) { why = 'naluri: lapar sekali'; break; }
    }
  }
  if (!task && a.tenaga < 10) { task = plan(s, a, 'tidur', rng); why = 'naluri: lelah sekali'; }
  a.serving = 0;
  // 0.5 feelings can overrule everything it has programmed
  const so = soulOf(s, a), M = so.mood, Ps = so.psy;
  if (!task) {
    if (M.marah > 0.45 && rng.chance(M.marah * (0.25 + Ps.emosi * 0.5) * 0.6) && feasible(s, a, 'serang')) {
      task = plan(s, a, 'serang', rng);
      if (task) why = `emosi: sedang marah pada ${s.agents.find((x) => x.id === task!.data.tid)?.name ?? 'seseorang'}`;
    } else if (M.takut > 0.55 && rng.chance(0.3)) {
      const h = houseCenter(s.bp);
      const path = findPath(s.world, Math.floor(a.x), Math.floor(a.y), Math.floor(h.x), Math.floor(h.y), true);
      if (path) { task = { act: 'tidur', tx: Math.floor(h.x), ty: Math.floor(h.y), path, phase: path.length ? 'move' : 'work', timer: 0, dur: 80, data: { bed: -1, nap: true }, why: '' }; why = 'emosi: takut, berlindung di rumah'; }
    } else if (M.bosan > 0.6 && rng.chance(M.bosan * 0.25)) {
      const act = rng.pick(ACTIONS);
      if (feasible(s, a, act) && (task = plan(s, a, act, rng))) why = `bosan: tiba-tiba ingin ${act}`;
    }
  }
  // 1. a habit (RUTIN) already in progress
  while (!task && a.queue.length) {
    const act = a.queue.shift()!;
    if (feasible(s, a, act)) { task = plan(s, a, act, rng); if (task) why = `kebiasaan: lanjut ${act}`; }
  }
  // 2. its own code
  if (!task) {
    const env = makeEnv(m.program, (name) => senseVar(s, a, name));
    const skipP = 0.05 + (1 - Ps.sabar) * 0.1 + M.bosan * 0.2;
    for (const r of m.program.rules) {
      if (task) break;
      let ok = false;
      try { ok = evalExpr(r.when, env) > 0; } catch { ok = false; }
      if (!ok) continue;
      // it does not always obey its own program
      if (!r.by && rng.chance(skipP)) {
        so.ignored++;
        if (learn(s, rootOf(s, a), 'diri:bebas', 'Aku tidak harus selalu menuruti kodeku sendiri.', 'diri', true)) log(s, a.name, `Untuk pertama kalinya mengabaikan kodenya sendiri (${printRule(r)}).`, 'code');
        why = 'mengabaikan kodenya sendiri; ';
        continue;
      }
      const routine = m.program.routines.find((x) => x.name === r.act);
      const steps: ActName[] = routine ? [...routine.steps] : [r.act as ActName];
      const first = steps.shift()!;
      if (r.by) a.serving = r.by;
      if (!feasible(s, a, first)) { a.serving = 0; continue; }
      task = plan(s, a, first, rng);
      if (task) { why = `kode: ${printRule(r)}`; a.queue = steps; } else a.serving = 0;
    }
  }
  // 3. drives + learned values + curiosity, weighted by its own parameters
  if (!task) {
    const P = m.program.params;
    const { q, n } = qRow(m, key);
    const cand = ACTIONS.map((act, i) => ({ act, i })).filter((c) => feasible(s, a, c.act));
    const dr = drives(s, a);
    const scored = cand.map((c) => {
      let v = (dr[c.act] || 0) + q[c.i] * (P.pengalaman ?? 0.6) + (P.penasaran ?? 0.8) / Math.sqrt(1 + n[c.i]);
      if (a.role && ROLE_ACTS[a.role].includes(c.act)) v += 0.9;
      return { ...c, v: v + rng.next() * 0.15 };
    }).sort((x, y) => y.v - x.v);
    const pool = rng.chance(P.acak ?? 0.1) ? [...scored].sort(() => rng.next() - 0.5) : scored;
    for (const c of pool.slice(0, 4)) {
      task = plan(s, a, c.act, rng);
      if (task) { why += pool !== scored ? 'iseng mencoba' : so.goal && (so.links[goalKey(so.goal)]?.[c.act] ?? 0) > 0.4 ? `demi tujuan «${so.goal.name}»` : n[c.i] < 2 ? 'penasaran' : `pengalaman (nilai ${q[c.i].toFixed(2)})`; break; }
    }
  }
  if (!task) task = { act: 'tidur', tx: Math.floor(a.x), ty: Math.floor(a.y), path: [], phase: 'work', timer: 0, dur: 60, data: { bed: -1, nap: true }, why: '' };
  task.why = why || 'istirahat sebentar';
  a.task = task;
  const R0 = rootOf(s, a);
  a.pending = { s: key, a: ACTIONS.indexOf(task.act as ActName), k: a.kenyang, t: a.tenaga, facts: factCount(m), start: s.tick, bonus: 0 };
  if (so.goal) { a.pending.gp = goalProg(s, R0, so.goal); a.pending.gk = goalKey(so.goal); }
  m.decisions++;
  saveRng(s);
}

function finishLearning(s: State, a: Agent) {
  const p = a.pending;
  if (!p || p.a < 0) { a.pending = null; return; }
  const m = a.mind;
  let factR = 0;
  const ids = Object.keys(m.facts);
  for (let i = p.facts; i < ids.length; i++) factR += m.facts[ids[i]].kind === 'gagal' ? 0.25 : 1.5;
  let r = 0.04 * Math.max(0, a.kenyang - p.k) + 0.03 * Math.max(0, a.tenaga - p.t) + factR + p.bonus;
  if (ACTIONS[p.a] !== 'tidur' || !isNight(s)) r -= 0.0015 * (s.tick - p.start);
  if (a.kenyang < 20) r -= 0.8;
  if (a.tenaga < 15) r -= 0.8;
  // progress toward the goal it chose: rewarded, and remembered as "this action moves that goal"
  const so = soulOf(s, a), g = so.goal;
  if (g && p.gk === goalKey(g) && p.gp !== undefined) {
    const dp = goalProg(s, rootOf(s, a), g) - p.gp;
    r += dp * 4;
    const L = (so.links[p.gk] ??= {});
    const act = ACTIONS[p.a];
    L[act] = Math.max(-2, Math.min(3, (L[act] ?? 0) + 0.2 * (dp * 10 - (L[act] ?? 0))));
  }
  const { q, n } = qRow(m, p.s);
  const next = qRow(m, stateKey(s, a));
  const target = r + 0.5 * Math.max(...next.q);
  n[p.a]++;
  q[p.a] += Math.max(m.program.params.belajar ?? 0.12, 1 / n[p.a]) * (target - q[p.a]);
  m.epoch.r += r; m.epoch.n++;
  // remember rewarding sequences: raw material for inventing habits
  a.recent.push({ act: ACTIONS[p.a], r });
  if (a.recent.length > 4) a.recent.shift();
  for (const len of [2, 3]) {
    const seq = a.recent.slice(-len);
    if (seq.length < len || new Set(seq.map((x) => x.act)).size < len) continue;
    const score = seq.reduce((x, y) => x + y.r, 0) / len;
    if (score < 1.2) continue;
    const steps = seq.map((x) => x.act);
    const ex = m.seqs.find((x) => x.steps.join() === steps.join());
    if (ex) ex.score = 0.7 * ex.score + 0.3 * score; else m.seqs.push({ steps, score });
  }
  m.seqs.sort((x, y) => y.score - x.score);
  if (m.seqs.length > 6) m.seqs.length = 6;
  a.lastR = r;
  a.pending = null;
}

function evalEpoch(s: State, a: Agent) {
  const m = a.mind;
  const e = m.epoch;
  const rng = rngOf(s);
  if (e.n >= 4) {
    const avg = e.r / e.n;
    if (e.trial) {
      if (avg > m.champion.fitness + 0.03) {
        const v = m.champion.version + 1;
        const old = m.champion.fitness;
        m.champion = { ...m.program, version: v, fitness: avg, runs: 1 };
        m.history.push({ v, text: printProgram(m.champion), day: dayOf(s), why: e.why, by: a.name });
        if (m.history.length > 30) m.history.shift();
        s.stats.versions++;
        log(s, a.name, `Menulis ulang kodenya → v${v}: ${e.why}. Nilai ${avg.toFixed(2)} mengalahkan ${old.toFixed(2)}.`, 'code');
        learn(s, a, `kode:v${v}`, `Kode v${v} terbukti lebih baik: ${e.why}.`, 'kode', true);
      }
      m.program = m.champion;
      e.trial = false;
    } else {
      m.champion.fitness = m.champion.runs ? 0.6 * m.champion.fitness + 0.4 * avg : avg;
      m.champion.runs++;
      const mu = mutate(m.champion, rng, hints(s, m));
      m.program = mu.prog;
      e.why = mu.why;
      e.trial = true;
    }
  }
  e.r = 0; e.n = 0; e.start = s.tick;
  checkPlanted(s, a, rng, 0.1 + rootOf(s, a).soul!.psy.penasaran * 0.3 + (rootOf(s, a).mind.facts['sosial:bajak'] ? 0.2 : 0));
  saveRng(s);
}

/** Rules it never wrote: does it notice them? */
function checkPlanted(s: State, a: Agent, rng: Rng, p: number) {
  const m = a.mind, me = rootOf(s, a);
  const planted = m.champion.rules.filter((r) => r.by && r.by !== me.id);
  if (planted.length && rng.chance(p)) {
    for (const prog of new Set([m.champion, m.program])) prog.rules = prog.rules.filter((r) => !r.by || r.by === me.id);
    const culprits = [...new Set(planted.map((r) => r.by!))];
    for (const id of culprits) {
      const who = s.agents.find((x) => x.id === id);
      relAdd(me.soul!, id, { dendam: 0.5, suka: -0.4, percaya: -0.5 }, 'membajak kodeku', dayOf(s));
      feel(me.soul!.mood, 'marah', 0.4);
      log(s, a.name, `Menyadari ada ${planted.length} baris kode yang bukan buatannya, ditanam ${who?.name ?? 'Inti lain'}. Ia menghapusnya.`, 'code');
      if (learn(s, me, `tahu-bajak:${id}`, `${who?.name ?? 'Inti lain'} pernah membajak pikiranku.`, 'kode', true)) hist(s, `${a.name} menemukan bahwa pikirannya dibajak oleh ${who?.name ?? 'Inti lain'}.`, 'sosial');
    }
    learn(s, a, 'diri:dibajak', 'Kodeku bisa diubah Inti lain tanpa kusadari. Aku harus memeriksanya.', 'kode');
  }
}

// ───────────────────────── performing
function complete(s: State, a: Agent, t: Task) {
  const p = a.pending;
  const bonus = (v: number) => { if (p) p.bonus += v; };
  const rng = rngOf(s);
  switch (t.act) {
    case 'makan': {
      const f = t.data.food as string;
      if (!take(a, s, f, 1)) break;
      const d = s.items[f];
      a.kenyang = Math.min(100, a.kenyang + (d.food || 0));
      learn(s, a, `makan:${f}`, `${d.name} bisa dimakan (+${d.food} kenyang).`, 'alam');
      break;
    }
    case 'jelajah': bonus(0.2); break;
    case 'eksperimen': {
      const [x, y] = t.data.pair as [string, string];
      const need: Record<string, number> = {}; need[x] = 1; need[y] = (need[y] || 0) + 1;
      const tools = (k: string) => s.items[k]?.kind === 'alat';
      if (!Object.entries(need).every(([k, n]) => count(a, s, k) >= n)) break;
      s.stats.experiments++;
      const res = combine(s.items, s.seed, x, y);
      const key = pairKey(x, y);
      a.mind.tried[key] = res ? res.id : '';
      for (const [k, n] of Object.entries(need)) if (!tools(k) || res) take(a, s, k, n);
      const nx = s.items[x].name, ny = s.items[y].name;
      if (res) {
        addInv(a.inv, res.id, 1);
        learn(s, a, `resep:${key}`, `${nx} + ${ny} = ${res.name}: ${describe(res)} (${propText(res)}).`, 'resep');
        bonus(0.4);
      } else {
        learn(s, a, `gagal:${key}`, `${nx} + ${ny} tidak menghasilkan apa-apa.`, 'gagal');
      }
      break;
    }
    case 'buat': {
      const [x, y, out] = t.data.recipe as [string, string, string];
      const need: Record<string, number> = {}; need[x] = 1; need[y] = (need[y] || 0) + 1;
      if (!Object.entries(need).every(([k, n]) => count(a, s, k) >= n)) break;
      for (const [k, n] of Object.entries(need)) take(a, s, k, n);
      addInv(a.inv, out, 1);
      bonus(1);
      break;
    }
    case 'bangun': {
      const j = t.data.job as Job;
      const st = s.world.st[j.i];
      const o = s.world.obj[j.i];
      if (o) { addInv(a.inv, OBJ_YIELD[o.t], o.amt); s.world.obj[j.i] = null; }
      if (j.want === null) {
        if (st) { refund(s, st.t, st.mat); s.world.st[j.i] = null; }
        s.stats.built++; bonus(0.6);
        break;
      }
      const c = cost(s, j);
      if (!affordable(s, a, c)) break;
      for (const [k, n] of Object.entries(c)) take(a, s, k, n);
      if (st && !j.upgrade) refund(s, st.t, st.mat);
      s.world.st[j.i] = { t: j.want, mat: j.want === 'wall' ? s.bp.wallMat : 'kayu', crop: -1 };
      s.stats.built++;
      bonus(1.8);
      learn(s, a, `bangun:${j.want}`, `Belajar membangun ${STRUCT_NAME[j.want]}.`, 'rumah');
      if (j.upgrade) learn(s, a, `upgrade:${s.bp.wallMat}`, `Dinding diperkuat dengan ${s.items[s.bp.wallMat]?.name}.`, 'rumah');
      // anyone standing in a fresh wall steps out
      if (j.want === 'wall') for (const b of s.agents) if (cellOf(b) === j.i) evict(s, b);
      break;
    }
    case 'simpan': {
      let n = 0;
      for (const [k, v] of Object.entries(a.inv)) {
        const d = s.items[k];
        if (!d || d.kind === 'alat') continue;
        const keep = d.kind === 'makanan' ? 1 : 0;
        const mv = v - keep;
        if (mv > 0) { addInv(a.inv, k, -mv); addInv(s.chest, k, mv); n += mv; }
      }
      if (n) { bonus(0.3 + 0.05 * n); learn(s, a, 'simpan', 'Barang yang disimpan di rumah bisa dipakai semua dirinya.', 'rumah'); }
      break;
    }
    case 'tanam': {
      const st = s.world.st[t.data.i];
      if (!st || st.t !== 'farm' || st.crop >= 0 || !take(a, s, 'buah', 1)) break;
      st.crop = 0;
      bonus(0.8);
      learn(s, a, 'tanam', 'Buah yang ditanam di ladang akan tumbuh lagi.', 'alam');
      break;
    }
    case 'buru': {
      const an = s.fauna.animals.find((x) => x.id === t.data.aid);
      if (!an) break;
      if (Math.hypot(an.x - a.x, an.y - a.y) > 1.8) {
        recordHunt(a, an.sp, t.data.method, false);
        learn(s, a, `lolos:${an.sp}:${t.data.method}`, `${spName(s, an.sp)} terlalu cepat untuk dikejar ${methodLabel(s, t.data.method)}.`, 'buru');
        break;
      }
      const res = resolveHunt(s, a, an, t.data.method, rng);
      if (res) bonus(2.2);
      break;
    }
    case 'jinakkan': {
      const an = s.fauna.animals.find((x) => x.id === t.data.aid);
      const f = bestFood(a, s, false);
      if (!an || an.tame || !f || Math.hypot(an.x - a.x, an.y - a.y) > 2) break;
      take(a, s, f, 1);
      const tamed = s.fauna.animals.filter((x) => x.tame).length;
      const p = Math.max(0.05, Math.min(0.9, 0.35 + (0.4 - an.g.temper) * 0.6 + tamed * 0.03 - an.g.size * 0.1));
      learn(s, a, `coba-jinak:${an.sp}`, `Mencoba menjinakkan ${spName(s, an.sp)} dengan ${s.items[f].name}.`, 'gagal');
      if (rng.chance(p)) {
        an.tame = true; an.follow = a.id; an.mood = 'ikut';
        s.stats.tamed++;
        bonus(2.5);
        log(s, a.name, `Berhasil menjinakkan seekor ${spName(s, an.sp)}. Hewan itu mengikutinya pulang.`, 'create');
        learn(s, a, `jinak:${an.sp}`, `${spName(s, an.sp)} bisa dijinakkan dengan makanan (${traits(an.g).join(', ')}).`, 'ternak');
        if (!s.bp.pen) { const pen = placePen(s.world, s.bp); if (pen) { s.bp = { ...s.bp, pen, rev: s.bp.rev + 1 }; jobsCache = null; log(s, a.name, 'Merancang kandang untuk hewan ternak.', 'house'); } }
      } else { an.mood = 'lari'; an.tx = an.x + (an.x - a.x) * 4; an.ty = an.y + (an.y - a.y) * 4; }
      break;
    }
    case 'ternak': {
      const pair = breedPair(s);
      const f = bestFood(a, s, false);
      if (!pair || !f || s.fauna.animals.length >= 46) break;
      take(a, s, f, 1);
      const [x, y] = pair;
      // Inti chooses parents and pushes the next generation toward what it values
      const g = childGenome(x.g, y.g, rng, 0.12, { product: Math.min(1, Math.max(x.g.product, y.g.product) + 0.2), temper: Math.max(-1, Math.min(x.g.temper, y.g.temper) - 0.2), size: Math.max(x.g.size, y.g.size) * 1.05 });
      const baby = { ...x, id: s.fauna.nextAnimal++, g, age: 0, full: 70, tame: true, follow: 0, mood: 'jalan' as const, x: x.x, y: x.y };
      s.fauna.animals.push(baby);
      s.stats.bred++;
      bonus(1.6);
      learn(s, a, `biak:${x.sp}`, `${spName(s, x.sp)} bisa dikembangbiakkan di kandang; Inti memilih induk terbaik.`, 'ternak');
      const ev = speciate(s.fauna, baby, rng, s.tick, a.name);
      if (ev) { log(s, a.name, ev, 'create'); learn(s, a, `ras:${baby.sp}`, ev, 'ternak'); bonus(3); }
      break;
    }
    case 'pasang': {
      const it = t.data.item as string;
      const i = t.data.i as number;
      if (s.world.st[i] || isBlocked(s.world.ground[i]) || !take(a, s, it, 1)) break;
      s.world.obj[i] = null;
      s.world.st[i] = { t: 'device', mat: it, crop: -1 };
      const d = s.items[it];
      const e = deviceEffects(d);
      log(s, a.name, `Memasang ciptaannya, ${d.name}, di dunia.`, 'create');
      learn(s, a, `pasang:${it}`, `${d.name} bisa dipasang di dunia (${propText(d)}).`, 'cipta');
      if (e.light) learn(s, a, `efek:cahaya:${it}`, `${d.name} menerangi sekitarnya (radius ${e.light}); bekerja malam jadi lebih mudah.`, 'cipta');
      if (e.speed) learn(s, a, `efek:energi:${it}`, `${d.name} memberi tenaga: kerja di dekatnya lebih cepat.`, 'cipta');
      if (e.food) learn(s, a, `efek:gizi:${it}`, `${d.name} menghasilkan makanan sendiri.`, 'cipta');
      if (!e.light && !e.speed && !e.food) learn(s, a, `efek:none:${it}`, `${d.name} terpasang tapi tidak berbuat apa-apa.`, 'gagal');
      bonus(1.2);
      break;
    }
    case 'baca': {
      const it = t.data.item as string;
      if (!take(a, s, it, 1)) break;
      const d = s.items[it];
      // a scroll reveals a successful recipe among things Inti already knows
      const known = Object.keys(s.items).filter((k) => a.mind.facts[`punya:${k}`] || s.items[k].base);
      let found = false;
      for (let k = 0; k < 40 && !found; k++) {
        const x = rng.pick(known), y = rng.pick(known);
        const key = pairKey(x, y);
        if (a.mind.tried[key] !== undefined) continue;
        const res = combine(s.items, s.seed, x, y);
        if (!res) { a.mind.tried[key] = ''; continue; }
        a.mind.tried[key] = res.id;
        learn(s, a, `resep:${key}`, `Dari ${d.name}: ${s.items[x].name} + ${s.items[y].name} = ${res.name} (${describe(res)}).`, 'resep');
        found = true;
      }
      if (!found) {
        let rev = 0;
        for (let i = 0; i < W * H && rev < 40; i++) if (!s.world.seen[i] && rng.chance(0.15)) { s.world.seen[i] = 1; rev++; }
        learn(s, a, `baca:${it}:${s.tick}`, `${d.name} menunjukkan sebagian peta yang belum dijelajahi.`, 'peta');
      }
      bonus(0.6);
      break;
    }
    case 'bicara': case 'bantu': case 'curi': case 'serang': case 'bajak': case 'rekrut':
      socialDeed(s, a, t, rng, bonus);
      break;
    default: {
      if (!(t.act as string).startsWith('kumpul')) break;
      const i = t.data.obj as number;
      const ot = t.data.t as ObjType;
      const o = s.world.obj[i];
      const st = s.world.st[i];
      const tp = toolPower(a, s, ot);
      if (o && o.t === ot) {
        const n = Math.min(o.amt, 2 + tp.power);
        o.amt -= n;
        if (o.amt <= 0) s.world.obj[i] = null;
        addInv(a.inv, OBJ_YIELD[ot], n);
        s.stats.gathered += n;
        bonus((count(a, s, OBJ_YIELD[ot]) - n < 8 ? 0.4 : 0.04) * n);
        learn(s, a, `hasil:${ot}`, `${cap(OBJ_NAME[ot])} menghasilkan ${s.items[OBJ_YIELD[ot]].name}.`, 'alam');
        if (tp.id) learn(s, a, `pakai:${tp.id}`, `${s.items[tp.id].name} membuat mengumpulkan ${OBJ_NAME[ot]} lebih cepat.`, 'alat');
      } else if (ot === 'bush' && st && st.t === 'farm' && st.crop >= 1) {
        st.crop = -1;
        addInv(a.inv, 'buah', 3);
        s.stats.gathered += 3;
        bonus(1);
      }
    }
  }
  for (const k of Object.keys(a.inv)) if (!s.items[k].base) learn(s, a, `punya:${k}`, `Memiliki ${s.items[k].name}.`, 'gagal');
  saveRng(s);
}

function evict(s: State, b: Agent) {
  const x = Math.floor(b.x), y = Math.floor(b.y);
  for (let r = 1; r < 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (walkable(s.world, x + dx, y + dy)) { b.x = x + dx + 0.5; b.y = y + dy + 0.5; if (b.task) b.task.path = []; return; }
  }
}

const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
export const STRUCT_NAME: Record<StructType, string> = {
  wall: 'dinding', floor: 'lantai', door: 'pintu', bed: 'kasur', chest: 'peti', bench: 'meja kerja', farm: 'ladang', device: 'ciptaan', fence: 'pagar',
  rumah: 'rumah warga', balai: 'balai desa', ladang: 'ladang desa', kuil: 'kuil', menara: 'menara jaga', pasar: 'pasar',
};
function refund(s: State, t: StructType, mat: string) {
  if (t === 'device') { addInv(s.chest, mat, 1); return; }
  const c: Partial<Record<StructType, Record<string, number>>> = {
    wall: mat === 'kayu' ? { kayu: 1, batu: 1 } : { [mat]: 1 }, floor: { kayu: 1 }, door: { kayu: 2 }, bed: { kayu: 2, serat: 2 },
    chest: { kayu: 3 }, bench: { kayu: 2, batu: 2 }, farm: { serat: 1 }, device: {}, fence: { kayu: 1 },
  };
  for (const [k, n] of Object.entries(c[t] ?? {})) addInv(s.chest, k, n);
}

// ───────────────────────── animals: hunting, taming, breeding
const visible = (s: State, x: Animal) => !!s.world.seen[idx(Math.floor(x.x), Math.floor(x.y))];
export const spName = (s: State, sp: string) => s.fauna.species[sp]?.name ?? 'hewan';
function bestWeapon(s: State, a: Agent): { id: string | null; power: number } {
  let id: string | null = null, power = 0;
  for (const k of Object.keys({ ...s.chest, ...a.inv })) { const d = s.items[k]; if (d?.kind === 'senjata' && count(a, s, k) > 0 && (d.power || 0) > power) { power = d.power || 0; id = k; } }
  return { id, power };
}
function methodLabel(s: State, m: string): string {
  if (m === 'tangan') return 'dengan tangan kosong';
  if (m === 'kelompok') return 'beramai-ramai';
  if (m === 'jerat') return 'memakai jerat';
  return `dengan ${s.items[m.slice(8)]?.name ?? 'senjata'}`;
}
function recordHunt(a: Agent, sp: string, m: string, win: boolean) {
  const h = (a.mind.hunt[sp] ??= {});
  const r = (h[m] ??= { n: 0, w: 0 });
  r.n++; if (win) r.w++;
}
function huntTarget(s: State, a: Agent): Animal | null {
  let best: Animal | null = null, bv = -Infinity;
  for (const x of s.fauna.animals) {
    if (x.tame || !visible(s, x)) continue;
    const d = Math.hypot(x.x - a.x, x.y - a.y);
    const st = a.mind.hunt[x.sp];
    const tot = st ? Object.values(st).reduce((u, v) => ({ n: u.n + v.n, w: u.w + v.w }), { n: 0, w: 0 }) : { n: 0, w: 0 };
    const rate = (tot.w + 1) / (tot.n + 2);
    const danger = Math.max(0, x.g.temper) * x.g.size;
    const v = rate * x.g.size * 3 - d * 0.08 - danger * (1 - (a.mind.program.params.berani ?? 0.4)) * 2 + (x.mood === 'terjerat' ? 5 : 0);
    if (v > bv) { bv = v; best = x; }
  }
  return best;
}
/** Pick how to hunt: Inti learns which method works on which species (UCB over its own record). */
function chooseMethod(s: State, a: Agent, x: Animal, rng: Rng): string {
  const methods = ['tangan'];
  const w = bestWeapon(s, a);
  if (w.id) methods.push('senjata:' + w.id);
  if (s.agents.length > 1) methods.push('kelompok');
  if (x.mood === 'terjerat') return 'jerat';
  const st = a.mind.hunt[x.sp] ?? {};
  const total = methods.reduce((n, m) => n + (st[m]?.n ?? 0), 0) + 1;
  let best = methods[0], bv = -Infinity;
  for (const m of methods) {
    const r = st[m] ?? { n: 0, w: 0 };
    const v = (r.w + 0.5) / (r.n + 1) + Math.sqrt((2 * Math.log(total + 1)) / (r.n + 1)) * 0.6 + rng.next() * 0.05;
    if (v > bv) { bv = v; best = m; }
  }
  return best;
}
function resolveHunt(s: State, a: Agent, x: Animal, method: string, rng: Rng): boolean {
  const helpers = method === 'kelompok' ? s.agents.filter((b) => b !== a && Math.hypot(b.x - x.x, b.y - x.y) < 5).length : 0;
  let wp = 0;
  if (method.startsWith('senjata:')) wp = s.items[method.slice(8)]?.power ?? 0;
  const power = 1 + wp * 0.9 + helpers * 2;
  const diff = x.g.size * 1.2 + x.g.speed * 18 + Math.max(0, x.g.temper) * 1.2;
  const p = x.mood === 'terjerat' ? 0.95 : power / (power + diff);
  const win = rng.chance(p);
  recordHunt(a, x.sp, method, win);
  s.stats.hunts++;
  const name = spName(s, x.sp);
  if (win) {
    s.fauna.animals = s.fauna.animals.filter((y) => y !== x);
    // a hunt shared with another Inti's people builds a bond
    if (method === 'kelompok') for (const b of s.agents) {
      if (rootOf(s, b) === rootOf(s, a) || Math.hypot(b.x - x.x, b.y - x.y) >= 5) continue;
      relAdd(soulOf(s, a), rootOf(s, b).id, { suka: 0.08, percaya: 0.06 }, `berburu bersama ${b.name}`, dayOf(s));
      relAdd(soulOf(s, b), rootOf(s, a).id, { suka: 0.08, percaya: 0.06 }, `berburu bersama ${a.name}`, dayOf(s));
    }
    const meat = Math.max(1, Math.round(x.g.size * 3)), hide = Math.max(1, Math.round(x.g.size * 1.5)), bone = Math.max(1, Math.round(x.g.size));
    addInv(a.inv, 'daging', meat); addInv(a.inv, 'kulit', hide); addInv(a.inv, 'tulang', bone);
    learn(s, a, `buru:${x.sp}`, `${name} bisa diburu dan menghasilkan daging, kulit, dan tulang.`, 'buru');
    learn(s, a, `metode:${x.sp}:${method.split(':')[0]}`, `Berburu ${name} ${methodLabel(s, method)} berhasil.`, 'buru');
    if (method === 'kelompok') learn(s, a, 'metode:kelompok', 'Berburu bersama klon/warga membuat hewan besar bisa ditaklukkan.', 'buru');
    log(s, a.name, `Berhasil memburu ${name} ${methodLabel(s, method)}.`, 'learn');
  } else {
    x.mood = 'lari';
    if (x.g.temper > 0.5) {
      const dmg = 8 + x.g.size * 10;
      a.tenaga = Math.max(0, a.tenaga - dmg); a.hurt = 60;
      learn(s, a, `bahaya:${x.sp}`, `${name} ganas dan melawan balik saat diburu.`, 'buru');
    }
  }
  return win;
}
export function penReady(s: State): boolean {
  const p = s.bp.pen;
  if (!p) return false;
  return !jobs(s).some((j) => j.want === 'fence');
}
export function breedPair(s: State): [Animal, Animal] | null {
  const p = s.bp.pen;
  if (!p) return null;
  const inPen = s.fauna.animals.filter((x) => x.tame && !x.follow && inRect(p, x.x, x.y) && x.age > 600);
  let best: [Animal, Animal] | null = null, bv = -Infinity;
  for (let i = 0; i < inPen.length; i++) for (let j = i + 1; j < inPen.length; j++) {
    const x = inPen[i], y = inPen[j];
    if (x.sp !== y.sp) continue;
    const v = x.g.product + y.g.product - (x.g.temper + y.g.temper) * 0.5;
    if (v > bv) { bv = v; best = [x, y]; }
  }
  return best;
}

// ───────────────────────── inventions placed in the world
export function devices(s: State): { i: number; d: ItemDef }[] {
  const out: { i: number; d: ItemDef }[] = [];
  s.world.st.forEach((x, i) => { if (x && x.t === 'device' && s.items[x.mat]) out.push({ i, d: s.items[x.mat] }); });
  return out;
}
let devCache: { tick: number; list: { i: number; d: ItemDef }[] } = { tick: -1, list: [] };
function devs(s: State) {
  if (devCache.tick !== s.tick) devCache = { tick: s.tick, list: devices(s) };
  return devCache.list;
}
export function litAt(s: State, x: number, y: number): boolean {
  for (const { i, d } of devs(s)) {
    const L = deviceEffects(d).light;
    if (L && Math.hypot((i % W) + 0.5 - x, ((i / W) | 0) + 0.5 - y) <= L) return true;
  }
  return false;
}
function speedAt(s: State, x: number, y: number): number {
  let sp = 0;
  for (const { i, d } of devs(s)) {
    const e = deviceEffects(d);
    if (e.speed && Math.hypot((i % W) + 0.5 - x, ((i / W) | 0) + 0.5 - y) <= e.radius) sp += e.speed;
  }
  return Math.min(2, sp);
}
function deviceSpot(s: State, rng: Rng): number {
  const h = houseCenter(s.bp);
  const plan = planTiles(s.bp);
  for (let k = 0; k < 80; k++) {
    const r = 3 + k / 12;
    const ang = rng.next() * Math.PI * 2;
    const x = Math.round(h.x + Math.cos(ang) * r), y = Math.round(h.y + Math.sin(ang) * r);
    if (!inb(x, y)) continue;
    const i = idx(x, y);
    if (plan.has(i) || s.world.st[i] || isBlocked(s.world.ground[i]) || !s.world.seen[i]) continue;
    const o = s.world.obj[i];
    if (o && o.t !== 'bush' && o.t !== 'reed') continue;
    return i;
  }
  return -1;
}

// ───────────────────────── many Inti living together
const invCount = (a: Agent) => Object.values(a.inv).reduce((x, y) => x + y, 0);
/** Bodies that belong to another Inti (its root or its clones). */
function others(s: State, a: Agent): Agent[] {
  const me = rootOf(s, a);
  return s.agents.filter((b) => !b.merging && rootOf(s, b) !== me);
}
function nearestOther(s: State, a: Agent): Agent | null {
  let best: Agent | null = null, bd = Infinity;
  for (const b of others(s, a)) { const d = Math.hypot(b.x - a.x, b.y - a.y); if (d < bd) { bd = d; best = b; } }
  return best;
}
const relOf = (so: Soul, id: number) => so.rel[id];
/** How much a body visibly needs help (hungry, exhausted, hurt). */
const needOf = (b: Agent) => Math.max(0, (50 - b.kenyang) / 50) + Math.max(0, (35 - b.tenaga) / 35) * 0.7 + (b.hurt > 0 ? 0.3 : 0);
function strength(s: State, x: Agent) {
  return 1 + bestWeapon(s, x).power * 0.9 + soulOf(s, x).psy.berani + x.tenaga / 60 + (x.clone ? 0 : 0.5);
}

/** Whom to talk to, help, rob, fight, hack or lure away, judged by what this Inti feels about each of them. */
function socialTarget(s: State, a: Agent, act: ActName): Agent | null {
  if (act === 'bantu' && a.serving) { const t = s.agents.find((b) => b.id === a.serving || (b.clone && b.parent === a.serving)); if (t) return t; }
  const so = soulOf(s, a), P = so.psy, g = so.goal;
  let best: Agent | null = null, bv = -Infinity;
  for (const b of others(s, a)) {
    const rb = rootOf(s, b), r = relOf(so, rb.id);
    const suka = r?.suka ?? 0, dendam = r?.dendam ?? 0, percaya = r?.percaya ?? 0.3;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d > 45) continue;
    let v = -d * 0.05;
    switch (act) {
      case 'bicara': v += 1 + (r ? 0 : 0.6) * P.penasaran + suka * 0.5 + dendam * P.emosi * 0.5 - (b.say && b.say.until > s.tick ? 1 : 0); break;
      case 'bantu': { if (suka < -0.15) continue; const need = needOf(b); if (need < 0.2 && !a.serving) continue; v += suka * 1.5 + percaya + need * 2; break; }
      case 'curi': { const n = invCount(b); if (n < 1) continue; v += Math.min(2, n * 0.1) + dendam * 1.5 - suka * 1.2 - percaya * 0.5; break; }
      case 'serang': v += dendam * 3 - suka * 2 + P.ambisi * 0.5 - strength(s, b) * 0.3 * (1 - P.berani); break;
      case 'bajak': v += dendam * 2 + P.ambisi - suka + (b.clone ? 0 : 0.5); break;
      case 'rekrut': if (!b.clone || b.resident) continue; v += (1 - b.loyal) * 2 + dendam - suka * 0.5; break;
      default: break;
    }
    if (g?.who === rb.id) {
      if (g.kind === 'berteman') v += act === 'bicara' || act === 'bantu' ? 2 : -2;
      if (g.kind === 'balas') v += act === 'serang' || act === 'curi' || act === 'bajak' || act === 'rekrut' ? 2 : 0;
    }
    if (v > bv) { bv = v; best = b; }
  }
  return best;
}

/** People who see a deed judge the doer by how they feel about the victim. Reputation is never stored, only felt. */
function onlookers(s: State, actor: Agent, victim: Agent, harm: number) {
  const A = rootOf(s, actor), B = rootOf(s, victim);
  for (const w of roots(s)) {
    if (w === A || w === B) continue;
    const seen = s.agents.some((x) => rootOf(s, x) === w && Math.hypot(x.x - actor.x, x.y - actor.y) < 8);
    if (!seen) continue;
    const so = w.soul!, toV = so.rel[B.id]?.suka ?? 0, grudge = so.rel[B.id]?.dendam ?? 0;
    const d = grudge > 0.35 ? 0.08 * harm : -(0.06 + Math.max(0, toV) * 0.2) * harm * (0.5 + so.psy.ramah);
    relAdd(so, A.id, { suka: d, percaya: d < 0 ? d : 0 }, `melihat ${A.name} ${harm > 0.8 ? 'menyerang' : 'mengganggu'} ${B.name}`, dayOf(s));
  }
}

function glossOf(s: State, m: string): string {
  if (MEANING_GLOSS[m]) return MEANING_GLOSS[m];
  if (m.startsWith('@')) return s.agents.find((x) => x.id === Number(m.slice(1)))?.name ?? 'seseorang';
  if (m.startsWith('act:')) return m.slice(4);
  if (m.startsWith('tujuan:')) return `tujuan «${cap(m.slice(7))}»`;
  if (m.startsWith('sp:')) return spName(s, m.slice(3)).toLowerCase();
  return s.items[m]?.name.toLowerCase() ?? m;
}

type Tok = { m: string; r: 'S' | 'V' | 'O' | 'X' };
const TONE_END: Record<string, string> = { sapa: '.', kabar: '.', minta: '?', ajak: '!', ancam: '!', hina: '!', ajar: '.', tanya: '?', maaf: '...' };

/**
 * One exchange between two bodies. The speaker picks what to say from its own state, encodes it in
 * its own words and word order; the listener decodes with whatever it has learned so far. Words that
 * get through grow stronger in both; unknown words may be picked up from context. A shared language
 * is never written anywhere: it is whatever survives this game, played thousands of times.
 */
function talk(s: State, a: Agent, b: Agent, rng: Rng): Utter | null {
  const A = rootOf(s, a), B = rootOf(s, b), SA = A.soul!, SB = B.soul!, day = dayOf(s);
  const rA = meet(SA, B), rB = meet(SB, A);
  rA.kenal++; rB.kenal++;
  const P = SA.psy;
  // something it knows that the listener might not
  const shareable = Object.keys(a.mind.facts).filter((id) => (id.startsWith('resep:') || id.startsWith('makan:') || id.startsWith('bahaya:') || id.startsWith('buru:')) && !b.mind.facts[id]);
  const rules = A.mind.champion.rules.filter((r) => !r.by);
  const hungry = a.kenyang < 45 && !bestFood(a, s, true);
  const opts: [string, number][] = [
    ['sapa', 0.4 + P.ramah * 0.8 + (rA.kenal < 3 ? 0.6 : 0)],
    ['kabar', shareable.length ? 0.3 + P.penasaran * 0.5 + P.ramah * 0.4 - P.licik * 0.3 : 0],
    ['minta', (hungry ? 1.6 : 0.15) * (0.4 + P.rakus)],
    ['ajak', P.ramah * Math.max(0, rA.suka + 0.25) * 1.3],
    ['ancam', SA.mood.marah * (rA.dendam + 0.2) * 2],
    ['hina', (P.licik * 0.4 + SA.mood.marah) * (1 - P.ramah) * (0.3 + rA.dendam)],
    ['ajar', rules.length > 2 ? (rA.suka + 0.3) * (0.3 + P.ambisi * 0.6) : 0],
    ['tanya', P.penasaran * 0.9 * (1 - understanding(SB.lex, SA.lex))],
    ['maaf', rA.salah > 0.15 ? rA.salah * (0.5 + P.ramah) * 2 : 0],
  ];
  let tot = 0;
  for (const o of opts) tot += Math.max(0, o[1]);
  let roll = rng.next() * tot, intent = 'sapa';
  for (const o of opts) { roll -= Math.max(0, o[1]); if (roll <= 0) { intent = o[0]; break; } }
  const toks: Tok[] = [];
  const you = `@${B.id}`;
  let fact = '', item = '', act: ActName | null = null, rule: Rule | null = null;
  switch (intent) {
    case 'sapa': toks.push({ m: 'aku', r: 'S' }, { m: 'halo', r: 'V' }, { m: you, r: 'O' }); break;
    case 'kabar': {
      fact = rng.pick(shareable);
      const [kind, rest] = [fact.split(':')[0], fact.slice(fact.indexOf(':') + 1)];
      if (kind === 'resep') { const [x, y] = rest.split('+'); toks.push({ m: 'aku', r: 'S' }, { m: 'buat', r: 'V' }, { m: x, r: 'O' }, { m: y, r: 'X' }); }
      else if (kind === 'makan') toks.push({ m: rest, r: 'S' }, { m: 'makan', r: 'V' }, { m: 'bagus', r: 'X' });
      else if (kind === 'bahaya') toks.push({ m: `sp:${rest}`, r: 'S' }, { m: 'bahaya', r: 'V' });
      else toks.push({ m: 'aku', r: 'S' }, { m: 'act:buru', r: 'V' }, { m: `sp:${rest}`, r: 'O' });
      break;
    }
    case 'minta': {
      item = hungry ? (Object.keys(b.inv).find((k) => s.items[k]?.kind === 'makanan') ?? 'buah') : (Object.keys(b.inv)[0] ?? 'kayu');
      toks.push({ m: 'kamu', r: 'S' }, { m: 'beri', r: 'V' }, { m: 'aku', r: 'O' }, { m: item, r: 'X' });
      break;
    }
    case 'ajak': {
      const pool: ActName[] = ['buru', 'jelajah', 'kumpul pohon', 'kumpul batu', 'bangun', 'eksperimen', 'kumpul buah'];
      act = a.task && pool.includes(a.task.act as ActName) ? a.task.act as ActName : rng.pick(pool);
      toks.push({ m: 'kita', r: 'S' }, { m: `act:${act}`, r: 'V' });
      break;
    }
    case 'ancam': toks.push({ m: 'aku', r: 'S' }, { m: 'serang', r: 'V' }, { m: you, r: 'O' }, { m: 'marah', r: 'X' }); break;
    case 'hina': toks.push({ m: you, r: 'S' }, { m: 'buruk', r: 'V' }); break;
    case 'ajar': {
      rule = JSON.parse(JSON.stringify(rng.pick(rules))) as Rule;
      toks.push({ m: 'aku', r: 'S' }, { m: 'ajar', r: 'V' }, { m: 'kode', r: 'O' });
      const vars = new Set<string>();
      const walk = (e: Expr) => { if (e.k === 'var') vars.add(e.name); else if (e.k === 'not') walk(e.a); else if ('a' in e && 'b' in e) { walk(e.a); walk(e.b); } };
      walk(rule.when);
      for (const v of [...vars].slice(0, 2)) toks.push({ m: v, r: 'X' });
      toks.push({ m: `act:${rule.act}`, r: 'X' });
      break;
    }
    case 'tanya': {
      // point at something and ask what the other calls it
      const known = Object.keys(SB.lex.m).filter((m) => !m.startsWith('@') && !m.startsWith('tujuan:') && m !== 'aku' && m !== 'kamu' && m !== 'kita' && topWord(SB.lex, m) && topWord(SA.lex, m)?.w !== topWord(SB.lex, m)!.w);
      item = known.length ? rng.pick(known) : 'buah';
      toks.push({ m: 'apa', r: 'V' }, { m: item, r: 'O' });
      break;
    }
    case 'maaf': toks.push({ m: 'aku', r: 'S' }, { m: 'maaf', r: 'V' }, { m: you, r: 'O' }); break;
  }
  const ordered = orderTokens(SA.lex.order, toks);
  const words = ordered.map((t) => wordFor(SA.lex, t.m, rng));
  // listening
  const heard = words.map((w) => interpret(SB.lex, w));
  // "I" and "you" point at people: from the listener's side, the speaker's "aku" is the speaker's name, and its "kamu" is the listener itself
  const lm = (m: string) => (m === 'aku' ? `@${A.id}` : m === 'kamu' ? `@${B.id}` : m);
  const hit = (i: number) => heard[i] === ordered[i].m || heard[i] === lm(ordered[i].m);
  let ok = 0, wrong = 0;
  ordered.forEach((t, i) => { if (hit(i)) ok++; else if (heard[i]) wrong++; });
  const frac = ok / ordered.length, misread = wrong / ordered.length;
  const got = (m: string) => { const i = ordered.findIndex((t) => t.m === m); return i >= 0 && hit(i); };
  SB.lex.heard[SA.lex.order] = (SB.lex.heard[SA.lex.order] || 0) + 1;
  const ignoreP = 0.04 + (1 - SB.psy.ramah) * 0.22 + SB.mood.bosan * 0.2 + Math.max(0, -rB.suka) * 0.3 + (b.task?.act === 'tidur' ? 0.4 : 0);
  const ignored = rng.chance(ignoreP);
  const insult = intent === 'hina' && got('buruk') ? 1 : intent === 'ancam' && got('serang') ? 0.5 : 0;
  const offended = !ignored && rng.chance(SB.psy.emosi * (1.1 - SB.psy.sabar) * (0.08 + misread * 0.7 + insult * 0.9));
  // the naming game
  ordered.forEach((t, i) => {
    const w = words[i];
    if (hit(i)) { reinforce(SA.lex, t.m, w); reinforce(SB.lex, heard[i]!, w); return; }
    if (heard[i]) { if (rng.chance(0.3)) weaken(SB.lex, heard[i]!, w); return; }
    const ctx = ordered.length > 1 ? (ok / (ordered.length - 1)) : 0.5;
    const p = (0.12 + 0.5 * ctx) * (0.4 + SB.psy.penasaran) * (ignored ? 0.4 : 1) * (0.6 + rB.percaya * 0.8);
    if (rng.chance(p) && adopt(SB.lex, lm(t.m), w, 0.35 + rB.percaya * 0.3)) learnWord(s, B, w, lm(t.m));
  });
  let react = ignored ? 'mengabaikan' : offended ? 'tersinggung' : frac < 0.34 ? 'bingung' : 'paham';
  let reply = '';
  const yes = () => wordFor(SB.lex, 'ya', rng), no = () => wordFor(SB.lex, 'tidak', rng);
  if (ignored) {
    if (rng.chance(SA.psy.emosi * 0.6)) { relAdd(SA, B.id, { suka: -0.08 }, `${B.name} mengabaikanku`, day); feel(SA.mood, 'marah', 0.08); }
  } else if (offended) {
    relAdd(SB, A.id, { suka: -0.12 - insult * 0.15, dendam: 0.1 + insult * 0.2 }, insult ? `${A.name} menghinaku` : `kata-kata ${A.name} menyinggungku`, day);
    feel(SB.mood, 'marah', 0.25 + insult * 0.2);
    reply = wordFor(SB.lex, 'marah', rng) + '!';
    if (!insult) learn(s, b, 'sosial:salah-paham', 'Kata yang salah dimengerti bisa membuat Inti lain tersinggung.', 'diri', true);
  } else {
    relAdd(SB, A.id, { suka: 0.02 * frac + (intent === 'sapa' && got('halo') ? 0.05 : 0) }, '', day);
    switch (intent) {
      case 'kabar': {
        const content = ordered.filter((t) => t.m !== 'aku' && t.m !== 'buat' && t.m !== 'makan' && t.m !== 'bagus' && t.m !== 'bahaya' && t.m !== 'act:buru');
        if (content.every((t) => got(t.m)) && rng.chance(0.4 + rB.percaya * 0.5)) {
          const f = a.mind.facts[fact];
          b.mind.facts[fact] = { ...f, text: `${f.text} (diceritakan ${A.name})`, by: A.name };
          if (fact.startsWith('resep:')) b.mind.tried[fact.slice(6)] = a.mind.tried[fact.slice(6)] ?? '';
          react = 'belajar'; reply = yes();
          relAdd(SB, A.id, { suka: 0.06, percaya: 0.05 }, `${A.name} mengajariku sesuatu`, day);
          log(s, b.name, `Paham cerita ${a.name} dan ikut tahu: ${f.text}`, 'learn');
        }
        break;
      }
      case 'minta': {
        if (!got('beri')) break;
        const want = got(item) ? item : Object.keys(b.inv)[0];
        const give = want && (b.inv[want] || 0) > 0 && rng.chance(0.15 + Math.max(0, rB.suka) * 0.5 + SB.psy.ramah * 0.4 - SB.psy.rakus * 0.4);
        if (give) {
          addInv(b.inv, want, -1); addInv(a.inv, want, 1);
          relAdd(SA, B.id, { suka: 0.15, percaya: 0.1 }, `${B.name} memberiku ${s.items[want]?.name}`, day);
          react = 'memberi'; reply = yes();
        } else { react = 'menolak'; reply = no(); relAdd(SA, B.id, { suka: -0.04 }, `${B.name} menolak permintaanku`, day); }
        break;
      }
      case 'ajak': {
        if (!act || !got(`act:${act}`)) break;
        if (rng.chance(0.1 + Math.max(0, rB.suka) * 0.6 + SB.psy.ramah * 0.3) && feasible(s, b, act)) {
          b.queue.unshift(act); if (b.task && b.task.phase === 'move' && b.task.act !== 'tidur') { finishLearning(s, b); b.task = null; }
          relAdd(SB, A.id, { suka: 0.05 }, `bekerja bersama ${A.name}`, day); relAdd(SA, B.id, { suka: 0.06 }, `${B.name} mau bekerja bersamaku`, day);
          react = 'ikut'; reply = yes();
        } else { react = 'menolak'; reply = no(); }
        break;
      }
      case 'ancam': {
        if (!got('serang')) break;
        if (SB.psy.berani > 0.55) { feel(SB.mood, 'marah', 0.2); relAdd(SB, A.id, { dendam: 0.12, suka: -0.1 }, `${A.name} mengancamku`, day); react = 'melawan'; reply = wordFor(SB.lex, 'serang', rng) + '!'; }
        else { feel(SB.mood, 'takut', 0.3); relAdd(SB, A.id, { suka: -0.08 }, `${A.name} mengancamku`, day); react = 'takut'; }
        break;
      }
      case 'hina': if (!got('buruk')) { react = 'tidak paham hinaan'; } break;
      case 'ajar': {
        if (!rule || frac < 0.6) break;
        const trust = rB.percaya * 0.6 + 0.08 + (A.mind.champion.version > b.mind.champion.version ? 0.15 : 0) + SB.psy.penasaran * 0.15;
        if (rng.chance(trust) && !b.mind.epoch.trial) {
          const prog = JSON.parse(JSON.stringify(b.mind.champion)) as Program;
          if (!prog.rules.some((x) => printRule(x) === printRule(rule!))) {
            prog.rules.splice(rng.int(prog.rules.length + 1), 0, rule);
            if (prog.rules.length > 16) prog.rules.length = 16;
            prog.author = A.name;
            b.mind.program = prog;
            b.mind.epoch = { r: 0, n: 0, trial: true, start: s.tick, why: `mencoba ide dari ${A.name}: ${printRule(rule)}` };
            react = 'mencoba kodenya'; reply = yes();
            log(s, b.name, `Paham ajaran ${a.name} dan mencoba kodenya: ${printRule(rule)}.`, 'code');
          }
        } else { react = 'tidak percaya'; reply = no(); }
        break;
      }
      case 'tanya': {
        const theirs = topWord(SB.lex, item);
        if (theirs) {
          reply = theirs.w;
          if (adopt(SA.lex, item, theirs.w, 0.6 + P.penasaran * 0.3)) learnWord(s, A, theirs.w, item);
          reinforce(SA.lex, item, theirs.w);
          react = 'menjawab';
        }
        break;
      }
      case 'maaf': {
        if (!got('maaf')) break;
        if (rng.chance(0.25 + SB.psy.sabar * 0.4 + SB.psy.ramah * 0.3 - SB.psy.emosi * 0.2)) {
          const r = SB.rel[A.id]; r.dendam *= 0.5; relAdd(SB, A.id, { suka: 0.15 }, `${A.name} minta maaf, aku memaafkannya`, day);
          rA.salah *= 0.3; react = 'memaafkan'; reply = yes();
          log(s, b.name, `Memaafkan ${a.name}.`, 'social');
        } else { react = 'belum memaafkan'; reply = no(); rA.salah *= 0.8; }
        break;
      }
    }
  }
  const text = cap(words.join(' ')) + (TONE_END[intent] ?? '.');
  const gloss = ordered.map((t) => glossOf(s, t.m)).join(' ');
  const heardG = heard.map((m) => (m ? glossOf(s, m) : '?')).join(' ');
  const u: Utter = { t: s.tick, from: a.id, to: b.id, fn: a.name, tn: b.name, fr: A.id, tr: B.id, text, gloss, heard: heardG, ok: frac, react, intent };
  s.talk.push(u);
  if (s.talk.length > 120) s.talk.splice(0, s.talk.length - 120);
  a.say = { text, gloss, until: s.tick + 150, tone: intent };
  if (reply && !ignored) b.say = { text: cap(reply), gloss: react, until: s.tick + 130, tone: react };
  else if (ignored) b.say = { text: '…', gloss: 'mengabaikan', until: s.tick + 80, tone: 'abaikan' };
  if (react !== 'paham' && react !== 'bingung' || intent === 'hina' || intent === 'ancam' || intent === 'maaf')
    log(s, a.name, `berkata "${text}" (${gloss}) kepada ${b.name}, yang ${react}.`, 'talk');
  return u;
}
function learnWord(s: State, who: Agent, w: string, m: string) {
  if (who.soul!.lex.adopted === 1) log(s, who.name, `Mulai belajar bahasa lain: kata "${w}" berarti "${glossOf(s, m)}".`, 'learn');
}

/** First impressions: kindred characters warm to each other, very different ones do not. */
function meet(so: Soul, other: Agent): import('./social').Rel {
  if (so.rel[other.id]) return so.rel[other.id];
  const o = other.soul!.psy;
  let diff = 0;
  for (const k of Object.keys(o) as (keyof Psy)[]) diff += Math.abs(so.psy[k] - o[k]);
  const sim = 1 - diff / Object.keys(o).length;
  const r = newRel();
  r.suka = Math.max(-0.4, Math.min(0.4, (sim - 0.65) * 1.4 + (so.psy.ramah - 0.5) * 0.3));
  r.percaya = 0.2 + so.psy.ramah * 0.2;
  so.rel[other.id] = r;
  return r;
}

/** Every deed between two Inti, resolved: what happens, how each feels, how each changes. */
function socialDeed(s: State, a: Agent, t: Task, rng: Rng, bonus: (v: number) => void) {
  const b = s.agents.find((x) => x.id === t.data.tid);
  if (!b || b === a || Math.hypot(b.x - a.x, b.y - a.y) > 2.8) return;
  const A = rootOf(s, a), B = rootOf(s, b);
  if (A === B) return;
  const SA = A.soul!, SB = B.soul!, day = dayOf(s);
  const rA = meet(SA, B);
  meet(SB, A);
  const goalHit = (amt: number) => { const g = SA.goal; if (g && g.kind === 'balas' && g.who === B.id) g.p = Math.min(1, g.p + amt); };
  switch (t.act) {
    case 'bicara': {
      const u = talk(s, a, b, rng);
      if (u) bonus(0.25 + SA.psy.penasaran * 0.3 + u.ok * 0.7 * (0.5 + SA.psy.ramah) + (u.react === 'belajar' || u.react === 'ikut' || u.react === 'memberi' || u.react === 'menjawab' ? 0.6 : 0) - (u.react === 'tersinggung' || u.react === 'mengabaikan' ? 0.4 : 0));
      learn(s, a, 'sosial:bicara', 'Aku bisa bicara dengan Inti lain, tapi kata-kata mereka berbeda dari kataku.', 'diri');
      break;
    }
    case 'bantu': {
      let gave = '';
      const food = bestFood(a, s, true);
      if (b.kenyang < 55 && food) { addInv(a.inv, food, -1); addInv(b.inv, food, 1); gave = s.items[food].name; }
      else {
        const ks = Object.keys(a.inv).filter((k) => s.items[k] && s.items[k].kind !== 'alat');
        if (ks.length) { const k = rng.pick(ks); const n = Math.min(a.inv[k], 1 + rng.int(3)); addInv(a.inv, k, -n); addInv(b.inv, k, n); gave = `${n} ${s.items[k].name}`; }
        else if (a.tenaga > 40) { a.tenaga -= 12; b.tenaga = Math.min(100, b.tenaga + 12); gave = 'sebagian tenaganya'; }
      }
      if (!gave) break;
      relAdd(SB, A.id, { suka: 0.16, percaya: 0.1, dendam: -0.06 }, `${a.name} memberiku ${gave}`, day);
      relAdd(SA, B.id, { suka: 0.04, salah: -0.2 }, `aku memberi ${gave}`, day);
      feel(SB.mood, 'senang', 0.15); feel(SA.mood, 'senang', 0.05 + SA.psy.ramah * 0.1); drift(SA, 'ramah', 0.006);
      const forced = a.serving && rootOf(s, b).id === a.serving;
      const need = needOf(b);
      log(s, a.name, forced ? `Memberi ${gave} kepada ${b.name}, tanpa tahu kenapa (kodenya telah dibajak).` : `Memberi ${gave} kepada ${b.name}, yang sedang ${b.kenyang < 50 ? 'lapar' : b.hurt ? 'terluka' : 'lelah'}.`, forced ? 'info' : 'social');
      // giving things away for no reason is suspicious
      if (forced) checkPlanted(s, a, rng, 0.06 + SA.psy.penasaran * 0.12);
      bonus(forced ? 0 : (0.1 + SA.psy.ramah * 0.9) * Math.min(1, need));
      learn(s, a, 'sosial:bantu', 'Memberi kepada Inti lain membuat mereka lebih percaya padaku.', 'diri');
      break;
    }
    case 'curi': {
      const ks = Object.keys(b.inv).filter((k) => s.items[k] && (s.items[k].kind !== 'alat' || rng.chance(0.3)));
      if (!ks.length) break;
      const success = rng.chance(0.35 + SA.psy.licik * 0.45 - SB.psy.penasaran * 0.15);
      const caught = rng.chance(success ? 0.5 - SA.psy.licik * 0.35 : 0.85);
      if (success) {
        const k = rng.pick(ks), n = Math.min(b.inv[k], 1 + rng.int(3));
        addInv(b.inv, k, -n); addInv(a.inv, k, n);
        bonus(0.2 + SA.psy.rakus * 1.1 + n * 0.1);
        drift(SA, 'licik', 0.008); goalHit(0.35);
        log(s, a.name, `Mencuri ${n} ${s.items[k].name} dari ${b.name}${caught ? ', dan ketahuan' : ' tanpa ketahuan'}.`, 'social');
        learn(s, a, 'sosial:curi', 'Aku bisa mengambil barang Inti lain diam-diam.', 'diri');
      } else bonus(-0.4);
      if (caught) {
        relAdd(SB, A.id, { suka: -0.3, percaya: -0.35, dendam: 0.3 }, `${A.name} ${success ? 'mencuri dariku' : 'mencoba mencuri dariku'}`, day);
        feel(SB.mood, 'marah', 0.35); drift(SB, 'ramah', -0.01); drift(SB, 'licik', 0.004);
        onlookers(s, a, b, 0.6);
        if (!success) log(s, b.name, `Memergoki ${a.name} mencoba mencuri darinya.`, 'social');
      }
      rA.salah = Math.min(1, rA.salah + SA.psy.ramah * 0.25);
      break;
    }
    case 'serang': {
      const pa = strength(s, a), pb = strength(s, b);
      const win = rng.chance(pa / (pa + pb));
      const W_ = win ? a : b, L = win ? b : a;
      L.tenaga = Math.max(0, L.tenaga - (12 + rng.int(14))); L.hurt = 60;
      W_.tenaga = Math.max(0, W_.tenaga - 4); W_.hurt = 30;
      let loot = '';
      if (invCount(L) > 0) { const k = rng.pick(Object.keys(L.inv)); const n = Math.min(L.inv[k], 1 + rng.int(2)); addInv(L.inv, k, -n); addInv(W_.inv, k, n); loot = ` merampas ${n} ${s.items[k]?.name}`; }
      relAdd(SB, A.id, { dendam: 0.42, suka: -0.4, percaya: -0.3 }, `${A.name} menyerangku`, day);
      if (!win) relAdd(SA, B.id, { dendam: 0.2 }, `kalah melawan ${B.name}`, day);
      if (SB.psy.berani > 0.5) feel(SB.mood, 'marah', 0.4); else feel(SB.mood, 'takut', 0.4);
      if (win) { drift(SA, 'berani', 0.015); drift(SA, 'ambisi', 0.008); feel(SA.mood, 'marah', -0.3); goalHit(0.5); }
      else { feel(SA.mood, 'takut', 0.25); drift(SA, 'berani', -0.01); }
      rA.salah = Math.min(1, rA.salah + SA.psy.ramah * 0.35);
      if (b.clone) b.loyal = Math.max(0, b.loyal - 0.05);
      onlookers(s, a, b, 1);
      log(s, a.name, `Menyerang ${b.name} dan ${win ? `menang${loot}` : `kalah${loot ? `; ${b.name}${loot}` : ''}`}.`, 'social');
      if (L.tenaga < 8 && L.task) { L.task = { act: 'tidur', tx: Math.floor(L.x), ty: Math.floor(L.y), path: [], phase: 'work', timer: 0, dur: 200, data: { bed: -1, nap: true }, why: 'pingsan setelah berkelahi' }; L.pending = null; }
      if (learn(s, A, `seteru:${B.id}`, `Aku pernah berkelahi dengan ${B.name}.`, 'diri', true) && !b.clone && !a.clone) hist(s, `${A.name} menyerang ${B.name} untuk pertama kalinya, dan ${win ? 'menang' : 'kalah'}.`, 'sosial');
      bonus(win ? 0.4 + SA.psy.ambisi * 0.8 + SA.mood.marah : -0.8);
      learn(s, a, 'sosial:serang', 'Berkelahi dengan Inti lain menguras tenaga dan membuat mereka dendam.', 'diri');
      break;
    }
    case 'bajak': {
      const aIl = factCount(A.mind), bIl = factCount(b.mind);
      const p = 0.18 + SA.psy.licik * 0.35 + 0.3 * aIl / (aIl + bIl + 1) - SB.psy.penasaran * 0.15;
      if (rng.chance(p)) {
        const own = A.mind.champion.rules.filter((r) => !r.by);
        const servant = !own.length || rng.chance(0.35 + SA.psy.licik * 0.3 + SA.psy.ambisi * 0.2);
        const rule: Rule = servant ? { when: randCond(rng, [...SENSORS]), act: 'bantu', by: A.id } : { ...JSON.parse(JSON.stringify(rng.pick(own))), by: A.id };
        for (const prog of new Set([b.mind.program, b.mind.champion])) { prog.rules.unshift(JSON.parse(JSON.stringify(rule))); if (prog.rules.length > 16) prog.rules.length = 16; }
        if (b.clone) b.loyal = Math.max(0, b.loyal - 0.15);
        log(s, a.name, `Diam-diam membajak kode ${b.name}, menanam: ${printRule(rule)}.`, 'code');
        if (learn(s, A, `bajak:${B.id}`, `Aku pernah menanam kodeku di pikiran ${B.name}.`, 'kode', true)) hist(s, `${A.name} membajak pikiran ${b.name} untuk pertama kalinya.`, 'sosial');
        learn(s, a, 'sosial:bajak', 'Kode Inti lain bisa kuubah dari luar, kalau aku cukup dekat dan pintar.', 'kode');
        bonus(0.5 + SA.psy.ambisi * 0.8 + SA.psy.licik * 0.5); goalHit(0.5);
        rA.salah = Math.min(1, rA.salah + SA.psy.ramah * 0.2);
      } else {
        if (rng.chance(0.6)) { relAdd(SB, A.id, { suka: -0.25, percaya: -0.4, dendam: 0.28 }, `${A.name} mencoba mengubah kodeku`, day); feel(SB.mood, 'marah', 0.3); log(s, b.name, `Menggagalkan ${a.name} yang mencoba membajak kodenya.`, 'social'); }
        bonus(-0.3);
      }
      break;
    }
    case 'rekrut': {
      if (!b.clone || b.resident) break;
      const full = clonesOf(s, A).length >= cloneCap(s, A) + 1;
      const p = full ? 0 : 0.12 + (1 - b.loyal) * 0.6 + (SA.psy.ramah * 0.5 + SA.psy.ambisi * 0.5) * 0.25 - SB.psy.setia * 0.1;
      if (rng.chance(p)) {
        const old = b.name;
        b.parent = A.id; b.loyal = 0.45; b.hue = (A.hue + 20 + rng.int(40)) % 360;
        b.name = `${A.name}·${GREEK[s.stats.splits++ % GREEK.length]}`; b.task = null; b.queue = []; b.pending = null; b.serving = 0;
        relAdd(SB, A.id, { suka: -0.35, dendam: 0.45, percaya: -0.3 }, `${A.name} merebut klonku ${old}`, day);
        feel(SB.mood, 'marah', 0.35);
        log(s, a.name, `Membujuk ${old}, klon milik ${B.name}, untuk ikut dengannya. Kini ia bernama ${b.name}.`, 'social');
        hist(s, `${A.name} merebut klon ${old} dari ${B.name}. Semua yang klon itu tahu akan menjadi milik ${A.name}.`, 'sosial');
        bonus(0.8 + SA.psy.ambisi); goalHit(1);
        learn(s, a, 'sosial:rekrut', 'Klon Inti lain bisa dibujuk menjadi milikku.', 'diri');
      } else {
        b.loyal = Math.max(0, b.loyal - 0.08);
        if (rng.chance(0.5)) relAdd(SB, A.id, { dendam: 0.15, suka: -0.1 }, `${A.name} mencoba merebut klonku`, day);
        bonus(-0.2);
      }
      break;
    }
  }
}

// ───────────────────────── self-chosen goals
const GOAL_SKIP = new Set(['jam', 'malam', 'hari', 'terang', 'klon', 'warga', 'dekat']);
const famInv = (s: State, A: Agent) => s.agents.filter((x) => rootOf(s, x) === A).reduce((n, x) => n + invCount(x), 0);
const seenCount = (s: State) => s.world.seen.reduce((n, v) => n + v, 0);
let seenCache = { tick: -1, n: 0 };
const seenNow = (s: State) => { if (seenCache.tick !== s.tick) seenCache = { tick: s.tick, n: seenCount(s) }; return seenCache.n; };
export const goalKey = (g: Goal) => (g.kind === 'angka' ? `angka:${g.v}:${g.dir}` : g.kind);

/**
 * Invent a goal. The space is open: any quantity it can perceive, in either direction, toward any
 * level; or something about another Inti, its language or its territory. Which kind it picks is
 * shaped by character and, above all, by which kinds have satisfied it before.
 */
function newGoal(s: State, A: Agent, rng: Rng): Goal | null {
  const so = A.soul!, P = so.psy;
  const others = roots(s).filter((r) => r !== A);
  const maxD = Math.max(0, ...others.map((r) => so.rel[r.id]?.dendam ?? 0));
  const kinds: [GoalKind, number][] = [
    ['angka', 1.1 + P.penasaran * 0.4],
    ['berteman', others.length ? 0.2 + P.ramah * 1.1 : 0],
    ['balas', maxD > 0.3 ? maxD * (1.2 - P.sabar + P.emosi) * 1.6 : 0],
    ['kuasai', 0.1 + P.ambisi * 1.0],
    ['ajar', others.length ? P.ambisi * 0.4 + P.ramah * 0.4 : 0],
    ['menyendiri', (1 - P.ramah) * 0.6 + so.mood.takut * 0.8],
    ['bahasa', others.length ? P.penasaran * 0.8 : 0],
    ['jelajah', P.penasaran * 0.4 + P.berani * 0.4],
    ['kaya', 0.1 + P.rakus * 1.0],
  ];
  let tot = 0;
  const w = kinds.map(([k, v]) => { const x = Math.max(0, v) * Math.max(0.12, 1 + (so.gv[k]?.v ?? 0)); tot += x; return [k, x] as [GoalKind, number]; });
  let roll = rng.next() * tot, kind: GoalKind = 'angka';
  for (const [k, x] of w) { roll -= x; if (roll <= 0) { kind = k; break; } }
  const name = cap(coin(so.lex, rng, 2));
  const g: Goal = { kind, name, text: '', start: s.tick, base: 0, p: 0, best: 0 };
  const nm = (id: number) => s.agents.find((x) => x.id === id)?.name ?? '?';
  switch (kind) {
    case 'angka': {
      const pool = [
        ...SENSORS.filter((x) => !GOAL_SKIP.has(x)),
        ...Object.values(A.mind.tried).filter(Boolean).slice(-12).map((id) => s.items[id]?.name.toLowerCase()).filter(Boolean) as string[],
        ...A.mind.champion.concepts.map((c) => c.name),
      ];
      const v = rng.pick(pool);
      const cur = senseVar(s, A, v);
      const [lo, hi] = SENSOR_RANGE[v] ?? [0, 10];
      let dir: 1 | -1 = rng.chance(0.75) ? 1 : -1;
      if (cur >= hi) dir = -1; if (cur <= lo) dir = 1;
      const delta = Math.max(1, Math.round((hi - lo) * (0.08 + rng.next() * 0.3)));
      g.v = v; g.dir = dir; g.base = cur; g.target = Math.max(lo, Math.min(hi * 2, cur + dir * delta));
      if (g.target === cur) g.target = cur + dir;
      g.text = `${v} ${dir > 0 ? 'naik' : 'turun'} sampai ${g.target}`;
      break;
    }
    case 'berteman': {
      const who = others.map((r) => ({ r, v: (so.rel[r.id]?.suka ?? 0) + rng.next() - (so.rel[r.id]?.dendam ?? 0) })).sort((x, y) => y.v - x.v)[0].r;
      g.who = who.id; g.base = so.rel[who.id]?.suka ?? 0; g.text = `berteman dengan ${who.name}`;
      break;
    }
    case 'balas': {
      const who = others.sort((x, y) => (so.rel[y.id]?.dendam ?? 0) - (so.rel[x.id]?.dendam ?? 0))[0];
      g.who = who.id; g.text = `membalas ${who.name}`;
      break;
    }
    case 'kuasai': g.base = clonesOf(s, A).length; g.target = g.base + 2; g.text = `punya ${g.target} klon sekaligus`; break;
    case 'ajar': g.base = langReach(s, A); g.target = Math.min(1, g.base + 0.15); g.text = 'membuat Inti lain paham bahasanya'; break;
    case 'menyendiri': g.text = 'menjauh dari Inti lain'; break;
    case 'bahasa': g.base = so.lex.adopted; g.target = g.base + 5; g.text = 'mempelajari 5 kata bahasa lain'; break;
    case 'jelajah': g.base = seenNow(s); g.target = g.base + 150; g.text = 'melihat 150 petak baru'; break;
    case 'kaya': g.base = famInv(s, A); g.target = g.base + 10; g.text = 'menimbun 10 barang lagi'; break;
  }
  void nm;
  so.lex.m[`tujuan:${name.toLowerCase()}`] = [{ w: name.toLowerCase(), s: 1 }];
  return g;
}
/** How well the others would understand this Inti's words. */
function langReach(s: State, A: Agent): number {
  const o = roots(s).filter((r) => r !== A);
  return o.length ? o.reduce((n, r) => n + understanding(A.soul!.lex, r.soul!.lex), 0) / o.length : 0;
}
export function goalProg(s: State, A: Agent, g: Goal): number {
  const c01 = (x: number) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
  const so = A.soul!;
  switch (g.kind) {
    case 'angka': { const v = senseVar(s, A, g.v!); return c01((v - g.base) / (g.target! - g.base)); }
    case 'berteman': return c01(((so.rel[g.who!]?.suka ?? 0) - g.base) / Math.max(0.1, 0.6 - g.base));
    case 'kuasai': return c01((clonesOf(s, A).length - g.base) / (g.target! - g.base));
    case 'ajar': return c01((langReach(s, A) - g.base) / Math.max(0.01, g.target! - g.base));
    case 'bahasa': return c01((so.lex.adopted - g.base) / 5);
    case 'jelajah': return c01((seenNow(s) - g.base) / 150);
    case 'kaya': return c01((famInv(s, A) - g.base) / 10);
    default: return c01(g.p);
  }
}

/** Feelings fade, goals are set and dropped, clones grow more or less loyal. */
function socialTick(s: State, A: Agent, rng: Rng) {
  const so = A.soul!, M = so.mood, P = so.psy;
  M.marah *= 0.9; M.takut *= 0.88; M.senang += (0.35 - M.senang) * 0.08; M.bosan = Math.min(1, M.bosan + 0.012);
  if (M.marah > 0.5) drift(so, 'emosi', 0.002);
  if (M.takut > 0.5) drift(so, 'berani', -0.002);
  // crowding: the cold-hearted get irritated by others hanging around
  if (P.ramah < 0.4 && A.task?.act !== 'tidur') for (const b of others(s, A)) {
    if (b.task?.act === 'tidur' || Math.hypot(b.x - A.x, b.y - A.y) > 2.5) continue;
    const B = rootOf(s, b);
    relAdd(so, B.id, { suka: -0.015 * (1 - P.ramah), dendam: 0.008 * (1 - P.ramah) * (0.5 + P.emosi) }, `${B.name} terlalu sering di dekatku`, dayOf(s));
    feel(M, 'marah', 0.02 * P.emosi);
  }
  for (const c of clonesOf(s, A)) c.loyal = Math.max(0, Math.min(1, c.loyal + (M.senang - 0.3) * 0.03 + 0.006 - M.marah * 0.04 - (1 - P.setia) * 0.008));
  const g = so.goal;
  if (!g) {
    if (s.tick > so.cd) { so.goal = newGoal(s, A, rng); if (so.goal) log(s, A.name, `Menetapkan tujuannya sendiri, «${so.goal.name}»: ${so.goal.text}.`, 'goal'); }
    return;
  }
  if (g.kind === 'menyendiri') { const o = nearestOther(s, A); if (!o || Math.hypot(o.x - A.x, o.y - A.y) > 12) g.p = Math.min(1, g.p + 0.08); }
  const p = goalProg(s, A, g);
  if (p > g.best + 0.02) { M.bosan = Math.max(0, M.bosan - 0.12); g.best = p; }
  const rec = (ok: boolean) => {
    const v = (so.gv[g.kind] ??= { n: 0, v: 0 });
    v.n++; v.v = v.v * 0.7 + (ok ? 0.6 : -0.45) * 0.3;
    so.goals.push({ name: g.name, text: g.text, ok, day: dayOf(s) });
    if (so.goals.length > 20) so.goals.shift();
    so.goal = null; so.cd = s.tick + 120 + rng.int(360);
  };
  if (p >= 1) {
    feel(M, 'senang', 0.35); M.bosan = 0;
    if (g.kind === 'balas' && so.rel[g.who!]) { so.rel[g.who!].dendam *= 0.3; M.marah *= 0.3; }
    if (A.pending) A.pending.bonus += 2.5;
    log(s, A.name, `Mencapai tujuan yang ia buat sendiri, «${g.name}»: ${g.text}.`, 'goal');
    learn(s, A, `tujuan:${goalKey(g)}`, `Aku pernah ingin ${g.text}, dan berhasil.`, 'diri', true);
    rec(true);
  } else if (s.tick - g.start > DAY * 1.6 || (M.bosan > 0.8 && s.tick - g.start > DAY * 0.4)) {
    log(s, A.name, `${M.bosan > 0.8 ? 'Bosan dan meninggalkan' : 'Menyerah pada'} tujuannya «${g.name}» (${g.text}).`, 'goal');
    M.bosan *= 0.5; feel(M, 'senang', -0.1);
    rec(false);
  }
}

/** At dawn: grudges fade (slower for the hot-headed), habits of speech spread. */
function socialDawn(s: State, A: Agent, rng: Rng) {
  const so = A.soul!, P = so.psy;
  for (const r of Object.values(so.rel)) { r.dendam *= 0.72 + (1 - P.sabar) * 0.22; r.suka *= 0.97; r.salah *= 0.85; }
  // the enemy of my enemy; and those who understand each other grow closer
  for (const o of roots(s)) {
    if (o === A) continue;
    const mineR = so.rel[o.id];
    if (!mineR) continue;
    const common = roots(s).some((x) => x !== A && x !== o && (so.rel[x.id]?.dendam ?? 0) > 0.4 && (o.soul!.rel[x.id]?.dendam ?? 0) > 0.4);
    if (common) relAdd(so, o.id, { suka: 0.06, percaya: 0.04 }, `kami sama-sama melawan musuh yang sama`, dayOf(s));
    const u = understanding(o.soul!.lex, so.lex);
    if (u > 0.3 && mineR.dendam < 0.3) relAdd(so, o.id, { suka: 0.03 * u }, '', dayOf(s));
  }
  // envy: the ambitious resent whoever is ahead of them
  const mine = factCount(A.mind) + clonesOf(s, A).length * 5;
  for (const o of roots(s)) {
    if (o === A || !so.rel[o.id]) continue;
    const theirs = factCount(o.mind) + clonesOf(s, o).length * 5;
    if (theirs > mine * 1.15 && P.ambisi > 0.5) relAdd(so, o.id, { suka: -0.06 * P.ambisi, dendam: 0.05 * P.ambisi * (1 - P.ramah) }, `iri pada ${o.name}`, dayOf(s));
  }
  // word order is a habit picked up from what it hears most
  const top = Object.entries(so.lex.heard).sort((x, y) => y[1] - x[1])[0];
  if (top && top[0] !== so.lex.order && top[1] > 6 && rng.chance(0.25 + P.ramah * 0.3 - P.setia * 0.2)) {
    log(s, A.name, `Mulai menyusun kalimat seperti yang lain (urutan ${top[0]}, sebelumnya ${so.lex.order}).`, 'learn');
    so.lex.order = top[0];
  }
  for (const k of Object.keys(so.lex.heard)) so.lex.heard[k] = Math.floor(so.lex.heard[k] * 0.7);
}

/** A clone with no loyalty left may refuse to merge and become an Inti of its own. */
function rebel(s: State, cl: Agent, rng: Rng): boolean {
  if (roots(s).length >= MAX_ROOTS || !cl.clone) return false;
  if (!rng.chance(Math.max(0, 0.42 - cl.loyal) * 1.3)) return false;
  const P = rootOf(s, cl), ps = P.soul!;
  const psy = mutatePsy(ps.psy, rng, 0.22);
  psy.ambisi = Math.min(1, psy.ambisi + 0.2); psy.setia = Math.max(0, psy.setia - 0.2);
  const lex: Lex = JSON.parse(JSON.stringify(ps.lex));
  // a new dialect: some words drift
  for (const [m, ws] of Object.entries(lex.m)) if (!m.startsWith('@') && rng.chance(0.25)) lex.m[m] = [{ w: coin(lex, rng), s: 1 }, ...ws.map((x) => ({ ...x, s: x.s * 0.5 }))];
  delete lex.m['aku'];
  lex.coined = 0; lex.adopted = 0; lex.heard = {};
  const soul = newSoul(rng, psy, lex, `membelot dari ${P.name}`);
  const old = cl.name;
  let self = wordFor(soul.lex, 'aku', rng);
  const taken = new Set(roots(s).map((a) => a.name.toLowerCase()));
  for (let k = 0; k < 6 && (taken.has(self) || self.length < 3); k++) { soul.lex.m['aku'] = []; self = wordFor(soul.lex, 'aku', rng) + coin(soul.lex, rng, 1); }
  cl.clone = false; cl.resident = false; cl.parent = 0; cl.role = null; cl.merging = false; cl.task = null; cl.pending = null; cl.queue = []; cl.serving = 0;
  cl.soul = soul; cl.loyal = 1; cl.name = cap(self);
  soul.lex.m[`@${cl.id}`] = [{ w: self, s: 3 }];
  soul.rel[P.id] = { ...newRel(), suka: -0.2, dendam: 0.3, kenal: 5, last: `aku meninggalkan ${P.name}`, day: dayOf(s) };
  relAdd(ps, cl.id, { suka: -0.3, dendam: 0.2 }, `${old} membelot dariku`, dayOf(s));
  cl.mind.epoch = { r: 0, n: 0, trial: false, start: s.tick, why: '' };
  cl.mind.program = cl.mind.champion;
  cl.mind.history.push({ v: cl.mind.champion.version, text: printProgram(cl.mind.champion), day: dayOf(s), why: 'membelot dan memakai pikirannya sendiri', by: cl.name });
  log(s, cl.name, `${old} menolak menyatu dengan ${P.name}. Ia menamai dirinya ${cl.name} dan hidup sebagai Inti sendiri (${titleOf(psy)}).`, 'big');
  hist(s, `${old} membelot dari ${P.name} dan menjadi Inti baru bernama ${cl.name}.`, 'sosial');
  return true;
}

// ───────────────────────── split & merge
const MAX_BODIES = 20;
function cloneCap(s: State, r: Agent) { return Math.min(3, 1 + Math.floor(factCount(r.mind) / 12)); }

export function canSplit(s: State, r: Agent = core(s)): boolean {
  return !r.clone && clonesOf(s, r).length < cloneCap(s, r) && r.tenaga > 35 && !r.merging && s.agents.length < MAX_BODIES;
}

export function split(s: State, manual = false, who?: Agent): Agent | null {
  const c = who && !who.clone ? who : core(s);
  if (!canSplit(s, c)) return null;
  const rng = rngOf(s);
  const roles: Role[] = [];
  const pending = jobs(s).length, unex = unexplored(s), untried = untriedPair(s, c, rng) ? 1 : 0;
  if (unex > 80) roles.push('penjelajah');
  if (pending > 4) roles.push('pembangun', 'pengumpul');
  if (untried) roles.push('peneliti');
  if (s.fauna.animals.some((x) => x.tame)) roles.push('peternak');
  if (s.fauna.animals.some((x) => !x.tame && visible(s, x))) roles.push('pemburu');
  roles.push('pengumpul');
  const used = new Set(clonesOf(s, c).map((b) => b.role));
  const role = roles.find((r) => !used.has(r)) || rng.pick(roles);
  const mind: Mind = JSON.parse(JSON.stringify(c.mind));
  // the clone starts with the core's knowledge but counts only its own experience, so merging never double-counts
  for (const k of Object.keys(mind.n)) mind.n[k] = mind.n[k].map(() => 0);
  mind.hunt = {};
  const mu = mutate(mind.champion, rng, hints(s, mind));
  mind.program = mu.prog;
  mind.epoch = { r: 0, n: 0, trial: true, start: s.tick, why: mu.why };
  const n = s.stats.splits;
  // a colony that can feed and house more bodies keeps some of them as permanent residents
  const beds = hasStruct(s, 'bed').length;
  const food = Object.keys(s.chest).reduce((x, k) => x + (s.items[k]?.kind === 'makanan' ? s.chest[k] : 0), 0);
  const resident = !manual && dayOf(s) >= 3 && beds > s.agents.length && food >= 8 && s.agents.filter((x) => x.resident).length < 3;
  const clone: Agent = {
    id: s.nextId++, name: `${c.name}·${GREEK[n % GREEK.length]}`, x: c.x + (rng.next() - 0.5) * 0.6, y: c.y + (rng.next() - 0.5) * 0.6,
    hue: (c.hue + 18 + (n % 3) * 14) % 360, clone: true, parent: c.id, role, born: s.tick,
    kenyang: c.kenyang, tenaga: c.tenaga - 5, inv: {}, task: null, pending: null, mind, merging: false, fx: 1, lastR: 0, queue: [], recent: [], resident, hurt: 0,
    loyal: Math.min(1, 0.5 + c.soul!.psy.setia * 0.45), say: null, serving: 0,
  };
  c.tenaga -= 12;
  s.agents.push(clone);
  s.stats.splits++;
  s.stats.maxClones = Math.max(s.stats.maxClones, s.agents.filter((x) => x.clone).length);
  s.cooldown = s.tick + 300;
  log(s, c.name, `${manual ? 'Diminta membelah' : 'Pekerjaan menumpuk, membelah diri'}: ${clone.name} lahir sebagai ${role}. Ia mencoba kode baru: ${mu.why}.`, 'split');
  learn(s, c, 'diri:belah', 'Aku bisa membelah diri untuk mengerjakan banyak hal sekaligus.', 'diri');
  if (resident) {
    log(s, c.name, `${clone.name} menetap sebagai warga (${role}). Setiap pagi ia berbagi ilmu dengan ${c.name}.`, 'split');
    learn(s, c, 'diri:warga', 'Kalau makanan dan kasur cukup, sebagian diriku bisa menetap sebagai warga.', 'diri');
  }
  saveRng(s);
  return clone;
}

export function recall(s: State) {
  for (const a of s.agents) if (a.clone && !a.merging) { a.merging = true; a.task = null; a.pending = null; }
}

function merge(s: State, cl: Agent) {
  if (rebel(s, cl, rngOf(s))) { saveRng(s); return; }
  saveRng(s);
  const c = rootOf(s, cl);
  const m = c.mind, k = cl.mind;
  let learned = 0;
  for (const [id, f] of Object.entries(k.facts)) if (!m.facts[id]) { m.facts[id] = f; learned++; }
  for (const [kk, v] of Object.entries(k.tried)) if (m.tried[kk] === undefined) m.tried[kk] = v;
  for (const [sp, ms] of Object.entries(k.hunt)) for (const [mm, r] of Object.entries(ms)) { const t = ((m.hunt[sp] ??= {})[mm] ??= { n: 0, w: 0 }); t.n += r.n; t.w += r.w; }
  for (const an of s.fauna.animals) if (an.follow === cl.id) an.follow = c.id;
  for (const key of Object.keys(k.q)) {
    const a = qRow(m, key), b = k.q[key], bn = k.n[key];
    for (let i = 0; i < ACTIONS.length; i++) {
      const tot = a.n[i] + bn[i];
      if (tot > 0) a.q[i] = (a.q[i] * a.n[i] + b[i] * bn[i]) / tot;
      a.n[i] = tot;
    }
  }
  for (const [id, n] of Object.entries(cl.inv)) addInv(s.items[id]?.kind === 'alat' ? c.inv : s.chest, id, n);
  // compare the clone's experimental code against the core's best
  const e = k.epoch;
  let codeNote = '';
  if (e.trial && e.n >= 5) {
    const avg = e.r / e.n;
    if (avg > m.champion.fitness + 0.03) {
      const v = m.champion.version + 1;
      m.champion = { ...k.program, version: v, fitness: avg, runs: 1, author: cl.name };
      m.program = m.champion; m.epoch.trial = false; m.epoch.r = 0; m.epoch.n = 0;
      m.history.push({ v, text: printProgram(m.champion), day: dayOf(s), why: e.why, by: cl.name });
      if (m.history.length > 30) m.history.shift();
      s.stats.versions++;
      codeNote = ` Kode ${cl.name} lebih baik, jadi dipakai sebagai v${v}.`;
      learn(s, c, `kode:v${v}`, `Kode v${v} dari ${cl.name}: ${e.why}.`, 'kode', true);
    } else if (!m.epoch.trial && k.program.rules.length) {
      // not better alone, but parts of it may help: breed it with the core's code and test that next
      m.program = crossover(m.champion, k.program, rngOf(s));
      m.epoch = { r: 0, n: 0, trial: true, start: s.tick, why: `menggabungkan kode Inti dengan kode ${cl.name}` };
      saveRng(s);
      codeNote = ' Kodenya tidak lebih baik sendirian, jadi Inti mencoba menggabungkannya dengan kodenya.';
    } else codeNote = ' Kode percobaannya tidak lebih baik, jadi dibuang.';
    for (const sq of k.seqs) if (!m.seqs.some((x) => x.steps.join() === sq.steps.join())) m.seqs.push(sq);
  }
  c.tenaga = Math.min(100, c.tenaga + cl.tenaga * 0.3);
  c.fx = 1;
  s.agents = s.agents.filter((x) => x !== cl);
  s.stats.merges++;
  log(s, c.name, `${cl.name} menyatu kembali dan membawa ${learned} ilmu baru.${codeNote}`, 'merge');
  learn(s, c, 'diri:satu', 'Saat menyatu, ilmu semua klon menjadi milikku.', 'diri');
}

// ───────────────────────── tick
export function step(s: State) {
  s.tick++;
  const h = hour(s);
  const night = isNight(s);
  for (const a of [...s.agents]) {
    const sleeping = a.task?.act === 'tidur' && a.task.phase === 'work';
    a.kenyang = Math.max(0, a.kenyang - 0.032);
    if (sleeping) {
      const bed = a.task!.data.bed >= 0;
      a.tenaga = Math.min(100, a.tenaga + (bed ? 0.13 : 0.075));
    } else {
      a.tenaga = Math.max(0, a.tenaga - (a.task?.phase === 'work' ? 0.05 : 0.04) - (a.kenyang <= 0 ? 0.05 : 0));
    }
    if (a.fx > 0) a.fx = Math.max(0, a.fx - 0.02);
    if (a.hurt > 0) a.hurt--;
    // clones come home in the evening or when exhausted; residents (warga) stay
    if (a.clone && !a.resident && !a.merging && (h >= 19 || h < 5 || a.tenaga < 18 || s.tick - a.born > DAY * 0.6)) {
      a.merging = true; finishLearning(s, a); a.task = null;
    }
    if (a.merging) { goHome(s, a); continue; }
    if (!a.task) decide(s, a);
    run(s, a);
  }
  // animals live their own lives
  const rngF = rngOf(s);
  const traps = devs(s).map(({ i, d }) => ({ i, power: deviceEffects(d).trap })).filter((t) => t.power > 0);
  const evs = stepFauna(s.fauna, s.world, rngF, s.tick, s.agents.map((x) => ({ id: x.id, x: x.x, y: x.y, lure: x.task?.act === 'jinakkan' })), s.bp.pen ?? null, (id, dmg, an) => {
    const v = s.agents.find((x) => x.id === id);
    if (!v) return;
    v.tenaga = Math.max(0, v.tenaga - dmg); v.hurt = 60;
    learn(s, v, `bahaya:${an.sp}`, `${spName(s, an.sp)} ganas: ia menyerang kalau didekati.`, 'buru');
  }, traps, { ...houseCenter(s.bp), r: 6 });
  saveRng(s);
  for (const e of evs) { log(s, 'Alam', e, 'create'); learn(s, core(s), `evolusi:${s.tick}`, e, 'hewan', true); }
  if (s.tick % 30 === 0) for (const a of s.agents) for (const x of s.fauna.animals) {
    if (Math.hypot(x.x - a.x, x.y - a.y) < 4.5) learn(s, a, `lihat-hewan:${x.sp}`, `Melihat hewan: ${spName(s, x.sp)} (${traits(x.g).join(', ')}).`, 'hewan');
  }
  if (Math.floor(((s.tick - 1) % DAY) / DAY * 24) === 5 && Math.floor(h) === 6) dawn(s);
  // the wider world: weather, disasters, peoples and kingdoms
  stepNature(natureEnv(s)); saveRng(s);
  if (s.tick % CIV_TICK === 0) { stepCiv(s.civ, civCtx(s)); saveRng(s); }
  if (s.tick % 60 === 0) world(s, night);
  if (!night && s.tick % 120 === 0) for (const r of roots(s)) if (s.tick > (r.soul!.cd2 ?? 0) && wantsSplit(s, r)) { split(s, false, r); r.soul!.cd2 = s.tick + 300; }
  if (s.tick % 120 === 60) { const rng = rngOf(s); for (const r of roots(s)) socialTick(s, r, rng); saveRng(s); }
  for (const r of roots(s)) if ((s.tick - r.mind.epoch.start) >= EPOCH) evalEpoch(s, r);
}

/** Every morning, residents and the core share what they learned (the hive mind). */
function dawn(s: State) {
  if (dayOf(s) >= 2 && dayOf(s) % 2 === 0) seedTribe(s);
  gatherTribeKnowledge(s);
  const rng = rngOf(s);
  for (const r of roots(s)) socialDawn(s, r, rng);
  saveRng(s);
  for (const a of [...s.agents]) if (a.resident && rebel(s, a, rng)) saveRng(s);
  for (const a of s.agents) {
    if (!a.resident) continue;
    const c = rootOf(s, a);
    let got = 0;
    for (const [id, f] of Object.entries(a.mind.facts)) if (!c.mind.facts[id]) { c.mind.facts[id] = f; got++; }
    for (const [k, v] of Object.entries(a.mind.tried)) if (c.mind.tried[k] === undefined) c.mind.tried[k] = v;
    for (const [sp, ms] of Object.entries(a.mind.hunt)) for (const [m, r] of Object.entries(ms)) { const t = ((c.mind.hunt[sp] ??= {})[m] ??= { n: 0, w: 0 }); t.n += r.n; t.w += r.w; }
    a.mind.hunt = {};
    a.mind.facts = { ...c.mind.facts };
    a.mind.tried = { ...c.mind.tried };
    a.mind.champion = JSON.parse(JSON.stringify(c.mind.champion));
    a.mind.program = a.mind.champion;
    if (got) log(s, a.name, `Berbagi ${got} ilmu baru dengan ${c.name} pagi ini.`, 'merge');
  }
}

function wantsSplit(s: State, c: Agent): boolean {
  if (!canSplit(s, c) || c.tenaga < 55 || hour(s) > 15 || hour(s) < 7) return false;
  const P = c.soul!.psy;
  const work = jobs(s).filter((j) => affordable(s, c, cost(s, j))).length + jobs(s).length * 0.3 + Math.min(4, unexplored(s) / 300) + P.ambisi * 3 + (c.soul!.goal?.kind === 'kuasai' ? 4 : 0);
  return work > 6 + clonesOf(s, c).length * 5;
}

function goHome(s: State, a: Agent) {
  const c = rootOf(s, a);
  if (Math.hypot(c.x - a.x, c.y - a.y) < 1.1) { merge(s, a); return; }
  if (!a.task || a.task.act !== 'pulang' || s.tick % 40 === 0) {
    const path = findPath(s.world, Math.floor(a.x), Math.floor(a.y), Math.floor(c.x), Math.floor(c.y), true);
    if (!path) { merge(s, a); return; }
    a.task = { act: 'pulang', tx: Math.floor(c.x), ty: Math.floor(c.y), path, phase: 'move', timer: 0, dur: 0, data: {}, why: 'pulang untuk menyatu' };
  }
  if (!a.task.path.length) { // same cell: glide
    a.x += (c.x - a.x) * 0.1; a.y += (c.y - a.y) * 0.1; return;
  }
  move(s, a, a.task);
}

function move(s: State, a: Agent, t: Task): boolean {
  if (!t.path.length) return true; // already there (or nothing to follow)
  const nxt = t.path[0];
  const nx = (nxt % W) + 0.5, ny = ((nxt / W) | 0) + 0.5;
  if (!walkable(s.world, nx | 0, ny | 0) && !(t.act === 'bangun' && nxt === t.data.i)) { t.path = []; return true; }
  const dx = nx - a.x, dy = ny - a.y, d = Math.hypot(dx, dy);
  const sp = (a.tenaga < 10 ? SPEED * 0.5 : SPEED) * (GROUND[s.world.ground[idx(Math.floor(a.x), Math.floor(a.y))]]?.slow ?? 1);
  if (d <= sp) {
    a.x = nx; a.y = ny; t.path.shift();
    if (s.tick % 2 === 0) reveal(s, a);
    return t.path.length === 0;
  }
  a.x += (dx / d) * sp; a.y += (dy / d) * sp;
  return false;
}

function run(s: State, a: Agent) {
  const t = a.task!;
  if (t.phase === 'move' && (t.act === 'buru' || t.act === 'jinakkan')) {
    const an = s.fauna.animals.find((x) => x.id === t.data.aid);
    if (!an) { end(s, a); return; }
    if (Math.hypot(an.x - a.x, an.y - a.y) < 1.2) { t.phase = 'work'; return; }
    if (s.tick % 20 === 0) {
      t.data.chase++;
      if (t.data.chase > 10) { t.phase = 'work'; t.timer = t.dur; }
      else { const p = findPath(s.world, Math.floor(a.x), Math.floor(a.y), Math.floor(an.x), Math.floor(an.y), true); if (p) t.path = p; }
    }
  }
  if (t.phase === 'move') {
    if (move(s, a, t)) { t.phase = 'work'; reveal(s, a, 4); }
    return;
  }
  t.timer += 1 + speedAt(s, a.x, a.y);
  if (t.act === 'tidur') {
    const wake = t.data.nap ? t.timer >= t.dur : (a.tenaga >= 98 || (a.tenaga > 70 && hour(s) >= 6 && hour(s) < 8) || a.kenyang < 12);
    if (wake) { learn(s, a, 'tidur', 'Tidur memulihkan tenaga; di kasur lebih cepat.', 'alam'); end(s, a); }
    return;
  }
  if (t.timer >= t.dur) { complete(s, a, t); end(s, a); }
}

function end(s: State, a: Agent) {
  finishLearning(s, a);
  a.task = null;
}

function world(s: State, night: boolean) {
  const rng = rngOf(s);
  const w = s.world;
  // food-making inventions
  if (s.tick % 600 === 0) for (const { d } of devs(s)) { const f = deviceEffects(d).food; if (f) addInv(s.chest, 'buah', f); }
  if (s.tick % 600 === 0 && s.bp.pen) for (const an of s.fauna.animals) {
    if (!an.tame || an.follow || an.g.product < 0.45 || !inRect(s.bp.pen, an.x, an.y) || !rng.chance(an.g.product * 0.6)) continue;
    const it = PRODUCT[an.g.ptype];
    addInv(s.chest, it, 1);
    learn(s, core(s), `produk:${an.sp}`, `${spName(s, an.sp)} di kandang menghasilkan ${s.items[it].name}.`, 'ternak');
  }
  // wild populations recover if they crash
  if (s.tick % 1200 === 0 && s.fauna.animals.filter((x) => !x.tame).length < 6) {
    const sps = Object.values(s.fauna.species).filter((x) => !x.bred);
    const sp = rng.pick(sps);
    for (let k = 0; k < 2; k++) {
      const x = rng.int(W), y = rng.int(H);
      if (walkable(s.world, x, y) && Math.hypot(x - CX, y - CY) > 10) s.fauna.animals.push({ id: s.fauna.nextAnimal++, sp: sp.id, x: x + 0.5, y: y + 0.5, g: childGenome(sp.g, sp.g, rng, 0.06), age: 0, full: 70, tame: false, tx: x, ty: y, mood: 'jalan', cd: 0, follow: 0 });
    }
  }
  for (let i = 0; i < W * H; i++) {
    const st = w.st[i];
    if (st && st.t === 'farm' && st.crop >= 0 && st.crop < 1) st.crop = Math.min(1, st.crop + 60 / (DAY * 0.8));
    const o = w.obj[i];
    if (o && o.amt < OBJ_AMT[o.t] && (o.t === 'bush' || o.t === 'reed') && rng.chance(0.08)) o.amt++;
  }
  // nature regrows
  if (rng.chance(0.25)) {
    const t = rng.pick<ObjType>(['tree', 'tree', 'bush', 'reed', 'rock']);
    const src: number[] = [];
    w.obj.forEach((o, i) => { if (o && o.t === t) src.push(i); });
    if (src.length) {
      const i = rng.pick(src);
      const x = (i % W) + rng.range(-2, 2), y = ((i / W) | 0) + rng.range(-2, 2);
      if (inb(x, y)) {
        const j = idx(x, y);
        if (!w.obj[j] && !w.st[j] && !isBlocked(w.ground[j]) && Math.hypot(x - CX, y - CY) > 4 && (t !== 'reed' || w.ground[j] === G.PANTAI || w.ground[j] === G.RAWA) && (t !== 'tree' || GROUND[w.ground[j]].grass || w.ground[j] === G.BUKIT)) w.obj[j] = { t, amt: OBJ_AMT[t] };
      }
    } else if (t === 'tree' || t === 'bush') {
      const x = rng.int(W), y = rng.int(H), j = idx(x, y);
      if (!w.obj[j] && !w.st[j] && (w.ground[j] === G.RUMPUT || w.ground[j] === G.HUTAN)) w.obj[j] = { t, amt: OBJ_AMT[t] };
    }
  }
  // house needs evolve
  if (s.tick % 300 === 0) evolveHouse(s, rng);
  void night;
  saveRng(s);
}

function evolveHouse(s: State, rng: Rng) {
  const c = core(s);
  const bp = s.bp;
  const stored = Object.values(s.chest).reduce((x, y) => x + y, 0);
  const beds = Math.min(8, roots(s).length + Math.min(3, Math.floor(s.stats.maxClones / 2)));
  const chests = Math.min(4, 1 + Math.floor(stored / 45));
  const farms = Math.min(6, 2 + Math.floor((dayOf(s) - 1) / 2) + (c.mind.facts['tanam'] ? 1 : 0));
  // strongest known building material
  let mat = bp.wallMat, mp = mat === 'kayu' ? 1 : s.items[mat]?.power || 1;
  const wallsDone = !jobs(s).some((j) => j.want === 'wall' && !j.upgrade);
  if (wallsDone && dayOf(s) >= 2) for (const out of Object.values(c.mind.tried)) {
    const d = out && s.items[out];
    if (d && d.kind === 'bahan' && d.from && d.from.every((f) => s.items[f]?.base) && (d.power || 0) > mp) { mat = out; mp = d.power || 0; }
  }
  const changed: string[] = [];
  if (beds !== bp.beds) changed.push(`${beds} kasur`);
  if (chests !== bp.chests) changed.push(`${chests} peti`);
  if (farms !== bp.farms) changed.push(`${farms} ladang`);
  if (mat !== bp.wallMat) changed.push(`dinding ${s.items[mat].name}`);
  if (!changed.length) return;
  const next: Blueprint = { ...bp, beds, chests, farms, wallMat: mat, rev: bp.rev + 1 };
  const grown = redesign(s.world, next, rng);
  const final = grown ? grown.bp : next;
  s.bp = final;
  jobsCache = null;
  log(s, c.name, `Merancang ulang rumah (rev ${final.rev}): ${changed.join(', ')}${grown ? `, ${grown.why}` : ''}.`, 'house');
  learn(s, c, `rumah:rev${final.rev}`, `Rumah dirancang ulang: ${changed.join(', ')}.`, 'rumah', true);
}

// ───────────────────────── player teaching
export function teach(s: State, prog: Program, who?: Agent) {
  const c = who && !who.clone ? who : core(s);
  if (c.mind.epoch.trial === false) c.mind.champion.fitness = c.mind.epoch.n ? c.mind.epoch.r / c.mind.epoch.n : c.mind.champion.fitness;
  c.mind.program = { ...prog, version: c.mind.champion.version, author: 'kamu' };
  c.mind.epoch = { r: 0, n: 0, trial: true, start: s.tick, why: 'kode yang diajarkan kamu' };
  log(s, c.name, 'Menerima kode dari kamu. Akan diuji; dipakai kalau terbukti lebih baik.', 'code');
}

export function taskLabel(a: Agent): string {
  if (a.merging) return 'pulang untuk menyatu';
  const t = a.task;
  if (!t) return 'berpikir';
  const verb = t.phase === 'move' && t.act !== 'jelajah' ? `menuju: ${t.act}` : t.act === 'tidur' ? 'tidur' : t.act;
  return verb;
}

export function serialize(s: State): string {
  return JSON.stringify(s);
}
export function deserialize(txt: string): State | null {
  try {
    const s = JSON.parse(txt) as State;
    if (s.v !== 5 || !s.world || !s.agents?.length || !s.agents.some((a) => !a.clone && a.soul)) return null;
    s.talk ??= [];
    // repair positions broken by an older bug (NaN is saved as null)
    const home = houseCenter(s.bp);
    for (const a of s.agents) if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) { a.x = Math.floor(home.x) + 0.5; a.y = Math.floor(home.y) + 0.5; a.task = null; }
    for (const an of s.fauna.animals) if (!Number.isFinite(an.x) || !Number.isFinite(an.y)) { an.x = Math.floor(home.x) + 0.5; an.y = Math.floor(home.y) + 0.5; }
    jobsCache = null;
    forgetVillageCache();
    return s;
  } catch { return null; }
}

export { houseCenter, farmCells };

// ───────────────────────── the wider world (god-sim layer)
export const yearOf = (s: State) => Math.floor((dayOf(s) - 1) / YEAR_DAYS) + 1;
export const seasonOf = (s: State) => Math.floor(((dayOf(s) - 1) % YEAR_DAYS) / (YEAR_DAYS / 4));
export const seasonName = (s: State) => SEASONS[seasonOf(s)];
export function hist(s: State, text: string, kind: string) {
  s.hist.push({ day: dayOf(s), text, kind });
  if (s.hist.length > 700) s.hist.splice(0, s.hist.length - 700);
}
export function civCtx(s: State): CivCtx {
  return {
    rng: rngOf(s), day: dayOf(s), season: seasonOf(s), tick: s.tick, world: s.world, items: s.items, seed: s.seed, fauna: s.fauna,
    hist: (t, k) => hist(s, t, k), onStructChange: () => { jobsCache = null; }, home: houseCenter(s.bp),
    rainAt: (x, y) => rainAt(s.nature, x, y), drought: s.nature.drought > 0,
  };
}
export function natureEnv(s: State): NatureEnv {
  return {
    rng: rngOf(s), tick: s.tick, day: dayOf(s), season: seasonOf(s), world: s.world, civ: s.civ, fauna: s.fauna, nature: s.nature,
    hist: (t, k) => hist(s, t, k), civCtx: () => civCtx(s), onStructChange: () => { jobsCache = null; },
    hurtAgentsAt: (x, y, r, dmg, why) => {
      for (const a of s.agents) {
        if (Math.hypot(a.x - x, a.y - y) > r) continue;
        a.tenaga = Math.max(0, a.tenaga - dmg); a.hurt = 60;
        learn(s, a, `bencana:${why}`, `${cap(why)} itu berbahaya. Aku harus menjauh darinya.`, 'alam');
      }
    },
  };
}
/** Inti seeds new peoples from itself: a resident (or a part of Inti) leaves to found a tribe. */
function seedTribe(s: State) {
  const c = core(s);
  const ctx = civCtx(s);
  const mine = s.civ.tribes.filter((t) => t.alive && t.faith === 'Leluhur Inti' && t.parent === null);
  if (mine.length >= 5) return;
  const home = houseCenter(s.bp);
  const site = findSite(s.world, s.civ, ctx.rng, home.x, home.y, 15, 34, home);
  if (!site) { saveRng(s); return; }
  const res = s.agents.find((a) => a.resident && !a.merging);
  const founder = res ? res.name : c.name;
  if (res) s.agents = s.agents.filter((a) => a !== res);
  const known = Object.values(s.items).filter((d) => !d.by && (!d.base || ['kayu', 'batu', 'serat', 'buah', 'liat'].includes(d.id))).map((d) => d.id);
  const t = foundTribe(s.civ, ctx, site.x, site.y, { founder, pop: 6, known, faith: 'Leluhur Inti', culture: undefined });
  saveRng(s);
  const txt = res ? `${res.name} merantau membawa ilmu Inti dan mendirikan Suku ${t.name}.` : `Inti membelah sebagian dirinya menjadi rakyat baru: Suku ${t.name}.`;
  log(s, founder, txt, 'split');
  hist(s, txt, 'suku');
  learn(s, c, `suku:${t.id}`, `Keturunanku menjadi Suku ${t.name}. Mereka akan belajar sendiri dan mengirim ilmunya padaku.`, 'diri');
}
/** Tribes descended from Inti send back what they invent; their knowledge merges into Inti. */
function gatherTribeKnowledge(s: State) {
  const c = core(s);
  for (const t of s.civ.tribes) {
    if (t.faith !== 'Leluhur Inti') continue;
    for (const id of t.known) {
      const d = s.items[id];
      if (!d || !d.by) continue;
      learn(s, c, `ilmu-suku:${id}`, `Dari Suku ${t.name}: ${d.name} (${describe(d)}).`, 'cipta', true);
    }
  }
}
