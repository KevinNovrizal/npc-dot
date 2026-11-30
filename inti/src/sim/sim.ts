import { Rng } from './rng';
import {
  CX, CY, H, OBJ_AMT, OBJ_NAME, OBJ_TYPES, OBJ_YIELD, W, findPath, genWorld, idx, inb, walkable, G, GROUND, isBlocked, isWater,
  type ObjType, type StructType, type World,
} from './world';
import { combine, describe, deviceEffects, initItems, pairKey, propText, type ItemDef } from './items';
import {
  ACTIONS, crossover, emptyProgram, evalExpr, makeEnv, mutate, printProgram, printRule,
  type ActName, type Expr, type Hints, type Program, type Rule,
} from './dsl';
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
interface Pending { s: string; a: number; k: number; t: number; facts: number; start: number; bonus: number }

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
}

const GREEK = ['α', 'β', 'γ', 'δ', 'ε', 'ζ', 'η', 'θ', 'κ', 'λ', 'μ', 'σ', 'φ', 'ψ', 'ω'];
const SPEED = 0.09;

let R = new Rng(1);
const rngOf = (s: State) => { R.s = s.rng; return R; };
const saveRng = (s: State) => { s.rng = R.s; };

export const hour = (s: State) => ((s.tick % DAY) / DAY) * 24;
export const dayOf = (s: State) => Math.floor(s.tick / DAY) + 1;
export const isNight = (s: State) => { const h = hour(s); return h >= 20 || h < 6; };
export const core = (s: State) => s.agents.find((a) => !a.clone)!;

function newMind(): Mind {
  const champion = emptyProgram();
  const cmp = (name: string, op: '<' | '>', v: number): Expr => ({ k: 'cmp', op, a: { k: 'var', name }, b: { k: 'num', v } });
  champion.rules = [
    { when: cmp('kenyang', '<', 25), act: 'makan' },
    { when: cmp('tenaga', '<', 18), act: 'tidur' },
  ];
  return {
    facts: {}, q: {}, n: {}, tried: {}, champion, program: champion,
    epoch: { r: 0, n: 0, trial: false, start: 0, why: '' },
    history: [{ v: 1, text: printProgram(champion), day: 1, why: 'naluri bawaan', by: 'lahir' }],
    decisions: 0, seqs: [], hunt: {},
  };
}

export function newGame(seed = (Math.random() * 1e9) | 0): State {
  R = new Rng(seed);
  const world = genWorld(R);
  const s: State = {
    v: 4, seed, tick: Math.round(DAY * (7 / 24)), rng: R.s, world, items: initItems(), chest: {},
    bp: initialBlueprint(), agents: [], nextId: 1, log: [],
    stats: { splits: 0, merges: 0, experiments: 0, built: 0, gathered: 0, maxClones: 1, versions: 1, hunts: 0, tamed: 0, bred: 0 },
    cooldown: 0, fauna: genFauna(world, R, 1), civ: newCiv(), nature: newNature(), hist: [],
  };
  const a: Agent = {
    id: s.nextId++, name: 'Inti', x: CX + 0.5, y: CY + 0.5, hue: 190, clone: false, parent: 0, role: null, born: s.tick,
    kenyang: 80, tenaga: 90, inv: {}, task: null, pending: null, mind: newMind(), merging: false, fx: 1, lastR: 0, queue: [], recent: [], resident: false, hurt: 0,
  };
  s.agents.push(a);
  reveal(s, a, 5);
  hist(s, 'Dunia tercipta. Di tengah benua, Inti membuka mata untuk pertama kali.', 'zaman');
  log(s, 'Inti', 'Inti lahir. Ia belum tahu apa-apa tentang dunia ini.', 'big');
  return s;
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
    case 'klon': return s.agents.length - 1;
    case 'barang': return Object.values(a.inv).reduce((x, y) => x + y, 0);
    case 'penemuan': return Object.values(a.mind.tried).filter(Boolean).length;
    case 'hari': return dayOf(s);
    case 'terang': return litAt(s, a.x, a.y) ? 1 : 0;
    case 'hewan': return s.fauna.animals.filter((x) => !x.tame && s.world.seen[idx(Math.floor(x.x), Math.floor(x.y))]).length;
    case 'ternak': return s.fauna.animals.filter((x) => x.tame).length;
    case 'warga': return s.agents.filter((x) => x.resident).length;
    case 'senjata': return bestWeapon(s, a).power;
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
  if (night && !litAt(s, a.x, a.y)) for (const k of Object.keys(d) as ActName[]) if (k !== 'tidur' && k !== 'makan') d[k]! *= 0.6;
  // Inti's own code can re-weight every drive (ATUR w_*)
  const P = a.mind.program.params;
  const W_: Record<string, string> = {
    makan: 'w_makan', tidur: 'w_tidur', bangun: 'w_bangun', tanam: 'w_bangun', simpan: 'w_kumpul', jelajah: 'w_jelajah',
    eksperimen: 'w_ilmu', baca: 'w_ilmu', buat: 'w_cipta', pasang: 'w_cipta', buru: 'w_buru', jinakkan: 'w_ternak', ternak: 'w_ternak',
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
  // 1. a habit (RUTIN) already in progress
  while (!task && a.queue.length) {
    const act = a.queue.shift()!;
    if (feasible(s, a, act)) { task = plan(s, a, act, rng); if (task) why = `kebiasaan: lanjut ${act}`; }
  }
  // 2. its own code
  if (!task) {
    const env = makeEnv(m.program, (name) => senseVar(s, a, name));
    for (const r of m.program.rules) {
      if (task) break;
      let ok = false;
      try { ok = evalExpr(r.when, env) > 0; } catch { ok = false; }
      if (!ok) continue;
      const routine = m.program.routines.find((x) => x.name === r.act);
      const steps: ActName[] = routine ? [...routine.steps] : [r.act as ActName];
      const first = steps.shift()!;
      if (!feasible(s, a, first)) continue;
      task = plan(s, a, first, rng);
      if (task) { why = `kode: ${printRule(r)}`; a.queue = steps; }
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
      if (task) { why = pool !== scored ? 'iseng mencoba' : n[c.i] < 2 ? 'penasaran' : `pengalaman (nilai ${q[c.i].toFixed(2)})`; break; }
    }
  }
  if (!task) task = { act: 'tidur', tx: Math.floor(a.x), ty: Math.floor(a.y), path: [], phase: 'work', timer: 0, dur: 60, data: { bed: -1, nap: true }, why: '' };
  task.why = why || 'istirahat sebentar';
  a.task = task;
  a.pending = { s: key, a: ACTIONS.indexOf(task.act as ActName), k: a.kenyang, t: a.tenaga, facts: factCount(m), start: s.tick, bonus: 0 };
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
  saveRng(s);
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

// ───────────────────────── split & merge
const cloneCap = (s: State) => Math.min(4, 1 + Math.floor(factCount(core(s).mind) / 9));

export function canSplit(s: State): boolean {
  const c = core(s);
  return s.agents.length - 1 < cloneCap(s) && c.tenaga > 35 && !c.merging;
}

export function split(s: State, manual = false): Agent | null {
  if (!canSplit(s)) return null;
  const c = core(s);
  const rng = rngOf(s);
  const roles: Role[] = [];
  const pending = jobs(s).length, unex = unexplored(s), untried = untriedPair(s, c, rng) ? 1 : 0;
  if (unex > 80) roles.push('penjelajah');
  if (pending > 4) roles.push('pembangun', 'pengumpul');
  if (untried) roles.push('peneliti');
  if (s.fauna.animals.some((x) => x.tame)) roles.push('peternak');
  if (s.fauna.animals.some((x) => !x.tame && visible(s, x))) roles.push('pemburu');
  roles.push('pengumpul');
  const used = new Set(s.agents.map((b) => b.role));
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
    id: s.nextId++, name: `${resident ? 'Warga' : 'Inti'}·${GREEK[n % GREEK.length]}`, x: c.x + (rng.next() - 0.5) * 0.6, y: c.y + (rng.next() - 0.5) * 0.6,
    hue: (c.hue + 40 + n * 47) % 360, clone: true, parent: c.id, role, born: s.tick,
    kenyang: c.kenyang, tenaga: c.tenaga - 5, inv: {}, task: null, pending: null, mind, merging: false, fx: 1, lastR: 0, queue: [], recent: [], resident, hurt: 0,
  };
  c.tenaga -= 12;
  s.agents.push(clone);
  s.stats.splits++;
  s.stats.maxClones = Math.max(s.stats.maxClones, s.agents.length - 1);
  s.cooldown = s.tick + 300;
  log(s, c.name, `${manual ? 'Diminta membelah' : 'Pekerjaan menumpuk, membelah diri'}: ${clone.name} lahir sebagai ${role}. Ia mencoba kode baru: ${mu.why}.`, 'split');
  learn(s, c, 'diri:belah', 'Aku bisa membelah diri untuk mengerjakan banyak hal sekaligus.', 'diri');
  if (resident) {
    log(s, c.name, `${clone.name} menetap sebagai warga (${role}). Setiap pagi ia berbagi ilmu dengan Inti.`, 'split');
    learn(s, c, 'diri:warga', 'Kalau makanan dan kasur cukup, sebagian diriku bisa menetap sebagai warga.', 'diri');
  }
  saveRng(s);
  return clone;
}

export function recall(s: State) {
  for (const a of s.agents) if (a.clone && !a.merging) { a.merging = true; a.task = null; a.pending = null; }
}

function merge(s: State, cl: Agent) {
  const c = core(s);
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
  if (!night && s.tick > s.cooldown && s.tick % 120 === 0 && wantsSplit(s)) split(s);
  const c = core(s);
  if ((s.tick - c.mind.epoch.start) >= EPOCH) evalEpoch(s, c);
}

/** Every morning, residents and the core share what they learned (the hive mind). */
function dawn(s: State) {
  const c = core(s);
  if (dayOf(s) >= 2 && dayOf(s) % 2 === 0) seedTribe(s);
  gatherTribeKnowledge(s);
  for (const a of s.agents) {
    if (!a.resident) continue;
    let got = 0;
    for (const [id, f] of Object.entries(a.mind.facts)) if (!c.mind.facts[id]) { c.mind.facts[id] = f; got++; }
    for (const [k, v] of Object.entries(a.mind.tried)) if (c.mind.tried[k] === undefined) c.mind.tried[k] = v;
    for (const [sp, ms] of Object.entries(a.mind.hunt)) for (const [m, r] of Object.entries(ms)) { const t = ((c.mind.hunt[sp] ??= {})[m] ??= { n: 0, w: 0 }); t.n += r.n; t.w += r.w; }
    a.mind.hunt = {};
    a.mind.facts = { ...c.mind.facts };
    a.mind.tried = { ...c.mind.tried };
    a.mind.champion = JSON.parse(JSON.stringify(c.mind.champion));
    a.mind.program = a.mind.champion;
    if (got) log(s, a.name, `Berbagi ${got} ilmu baru dengan Inti pagi ini.`, 'merge');
  }
}

function wantsSplit(s: State): boolean {
  const c = core(s);
  if (!canSplit(s) || c.tenaga < 55 || hour(s) > 15 || hour(s) < 7) return false;
  const work = jobs(s).filter((j) => affordable(s, c, cost(s, j))).length + jobs(s).length * 0.3 + Math.min(4, unexplored(s) / 300);
  return work > 6 + (s.agents.length - 1) * 5;
}

function goHome(s: State, a: Agent) {
  const c = core(s);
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
  const beds = 1 + Math.min(3, s.stats.maxClones);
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
export function teach(s: State, prog: Program) {
  const c = core(s);
  if (c.mind.epoch.trial === false) c.mind.champion.fitness = c.mind.epoch.n ? c.mind.epoch.r / c.mind.epoch.n : c.mind.champion.fitness;
  c.mind.program = { ...prog, version: c.mind.champion.version, author: 'kamu' };
  c.mind.epoch = { r: 0, n: 0, trial: true, start: s.tick, why: 'kode yang diajarkan kamu' };
  log(s, c.name, 'Menerima kode dari kamu. Akan diuji setengah hari; dipakai kalau terbukti lebih baik.', 'code');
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
    if (s.v !== 4 || !s.world || !s.agents?.length) return null;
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
