import { Rng } from './rng';

export const W = 128;
export const H = 88;

/** Ground types. Each one is drawn as pixel art so the soils are easy to tell apart. */
export const G = { RUMPUT: 0, PANTAI: 1, AIR: 2, LAUT: 3, HUTAN: 4, BUKIT: 5, GUNUNG: 6, SALJU: 7, GURUN: 8, RAWA: 9, KAWAH: 10, ABU: 11 } as const;
export interface GroundInfo { name: string; desc: string; block: boolean; water: boolean; grass: boolean; slow: number }
export const GROUND: GroundInfo[] = [
  { name: 'Padang rumput', desc: 'Tanah subur. Hewan merumput di sini; semak buah tumbuh.', block: false, water: false, grass: true, slow: 1 },
  { name: 'Pantai berpasir', desc: 'Pasir di tepi air. Serat dan liat tumbuh di sini.', block: false, water: false, grass: false, slow: 0.9 },
  { name: 'Air dangkal', desc: 'Danau atau tepi laut. Tidak bisa diseberangi.', block: true, water: true, grass: false, slow: 1 },
  { name: 'Laut dalam', desc: 'Laut lepas. Memisahkan benua.', block: true, water: true, grass: false, slow: 1 },
  { name: 'Tanah hutan', desc: 'Tanah gelap dan lembab. Pohon tumbuh rapat.', block: false, water: false, grass: true, slow: 0.85 },
  { name: 'Perbukitan', desc: 'Tanah berbatu. Banyak batu, kadang kristal.', block: false, water: false, grass: false, slow: 0.75 },
  { name: 'Gunung', desc: 'Batu cadas yang terjal. Tidak bisa didaki.', block: true, water: false, grass: false, slow: 1 },
  { name: 'Salju', desc: 'Tanah beku. Berat dilalui; kristal kadang muncul.', block: false, water: false, grass: false, slow: 0.65 },
  { name: 'Gurun', desc: 'Pasir panas dan kering. Sedikit kehidupan.', block: false, water: false, grass: false, slow: 0.8 },
  { name: 'Rawa', desc: 'Tanah becek. Serat dan liat berlimpah, tapi lambat dilalui.', block: false, water: false, grass: true, slow: 0.6 },
  { name: 'Kawah', desc: 'Tanah hangus bekas meteor. Kristal bisa ditemukan di sini.', block: false, water: false, grass: false, slow: 0.85 },
  { name: 'Tanah hangus', desc: 'Bekas kebakaran. Rumput akan tumbuh lagi perlahan.', block: false, water: false, grass: false, slow: 1 },
];
export const isWater = (g: number) => GROUND[g]?.water ?? false;
export const isBlocked = (g: number) => GROUND[g]?.block ?? true;

export type ObjType = 'tree' | 'rock' | 'reed' | 'bush' | 'clay' | 'crystal';
export const OBJ_TYPES: ObjType[] = ['tree', 'rock', 'reed', 'bush', 'clay', 'crystal'];
export const OBJ_NAME: Record<ObjType, string> = {
  tree: 'pohon', rock: 'batu', reed: 'serat', bush: 'buah', clay: 'liat', crystal: 'kristal',
};
export const OBJ_YIELD: Record<ObjType, string> = {
  tree: 'kayu', rock: 'batu', reed: 'serat', bush: 'buah', clay: 'liat', crystal: 'kristal',
};
export const OBJ_AMT: Record<ObjType, number> = { tree: 4, rock: 5, reed: 3, bush: 3, clay: 4, crystal: 2 };

export interface Obj { t: ObjType; amt: number }
export type StructType = 'wall' | 'floor' | 'door' | 'bed' | 'chest' | 'bench' | 'farm' | 'device' | 'fence' | 'rumah' | 'balai' | 'ladang' | 'kuil' | 'menara' | 'pasar';
/** `own` is the village id for buildings that belong to a tribe. */
export interface Struct { t: StructType; mat: string; crop: number; own?: number }

export interface World {
  ground: number[]; // index into GROUND
  obj: (Obj | null)[];
  st: (Struct | null)[];
  seen: number[]; // 0/1
}

export const idx = (x: number, y: number) => y * W + x;
export const inb = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
export const CX = Math.floor(W / 2);
export const CY = Math.floor(H / 2);

/** Smooth value noise built from the world seed (no tables, so any seed gives a new world). */
function noise(seed: number) {
  const h = (x: number, y: number) => {
    let n = (x * 374761393 + y * 668265263 + seed * 2246822519) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const sm = (t: number) => t * t * (3 - 2 * t);
  const v = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = sm(x - xi), yf = sm(y - yi);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
  return (x: number, y: number, oct = 4) => {
    let s = 0, amp = 1, f = 1, tot = 0;
    for (let o = 0; o < oct; o++) { s += v(x * f, y * f) * amp; tot += amp; amp *= 0.5; f *= 2; }
    return s / tot;
  };
}

export function genWorld(rng: Rng): World {
  const n = W * H;
  const ground = new Array(n).fill(G.RUMPUT);
  const obj: (Obj | null)[] = new Array(n).fill(null);
  const st: (Struct | null)[] = new Array(n).fill(null);
  const seen = new Array(n).fill(0);
  const farFromHome = (x: number, y: number, d: number) => Math.hypot(x - CX, y - CY) > d;

  const elevN = noise(rng.int(1e9)), moistN = noise(rng.int(1e9)), tempN = noise(rng.int(1e9));
  // continents: the home continent in the middle, plus a few others across the sea
  const blobs: { x: number; y: number; r: number }[] = [{ x: CX, y: CY, r: 30 + rng.next() * 8 }];
  const more = 3 + rng.int(3);
  for (let k = 0; k < more; k++) {
    const ang = rng.next() * Math.PI * 2, dist = 34 + rng.next() * 22;
    blobs.push({ x: CX + Math.cos(ang) * dist * 1.3, y: CY + Math.sin(ang) * dist * 0.8, r: 12 + rng.next() * 16 });
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let cont = 0;
    for (const b of blobs) cont = Math.max(cont, 1 - Math.hypot((x - b.x) / 1.25, y - b.y) / b.r);
    const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
    const e = 0.6 * elevN(x / 22, y / 22) + 0.68 * cont - 0.38 - (edge < 6 ? (6 - edge) * 0.06 : 0);
    const m = moistN(x / 18, y / 18, 3);
    const lat = 1 - Math.abs(y - H / 2) / (H / 2);
    const temp = lat * 0.75 + tempN(x / 30, y / 30, 2) * 0.45 - Math.max(0, e - 0.35) * 0.9;
    let g: number;
    if (e < -0.02) g = G.LAUT;
    else if (e < 0.06) g = G.AIR;
    else if (e < 0.1) g = G.PANTAI;
    else if (e > 0.5) g = G.GUNUNG;
    else if (temp < 0.22) g = G.SALJU;
    else if (e > 0.38) g = G.BUKIT;
    else if (m > 0.6 && e < 0.22) g = G.RAWA;
    else if (m > 0.5) g = G.HUTAN;
    else if (m < 0.38 && temp > 0.6) g = G.GURUN;
    else g = G.RUMPUT;
    ground[idx(x, y)] = g;
  }
  // a gentle, open clearing for the first home
  for (let y = CY - 8; y <= CY + 8; y++) for (let x = CX - 10; x <= CX + 10; x++) {
    const d = Math.hypot((x - CX) / 1.2, y - CY);
    if (d < 7.5) ground[idx(x, y)] = G.RUMPUT;
    else if (d < 9 && isBlocked(ground[idx(x, y)]) && ground[idx(x, y)] !== G.AIR) ground[idx(x, y)] = G.BUKIT;
  }
  // a small pond near home, so water is known early
  const pa = rng.next() * Math.PI * 2, px = Math.round(CX + Math.cos(pa) * 11), py = Math.round(CY + Math.sin(pa) * 8);
  for (let y = py - 3; y <= py + 3; y++) for (let x = px - 4; x <= px + 4; x++) {
    if (!inb(x, y)) continue;
    const d = Math.hypot((x - px) * 0.8, y - py) + (rng.next() - 0.5) * 0.6;
    if (d < 2) ground[idx(x, y)] = G.AIR; else if (d < 3 && !isWater(ground[idx(x, y)])) ground[idx(x, y)] = G.RAWA;
  }

  const put = (x: number, y: number, t: ObjType) => { obj[idx(x, y)] = { t, amt: OBJ_AMT[t] }; };
  const ODDS: Partial<Record<number, [ObjType, number][]>> = {
    [G.HUTAN]: [['tree', 0.42], ['bush', 0.05]],
    [G.RUMPUT]: [['tree', 0.035], ['bush', 0.035], ['rock', 0.008]],
    [G.BUKIT]: [['rock', 0.16], ['tree', 0.03], ['crystal', 0.006]],
    [G.SALJU]: [['rock', 0.05], ['crystal', 0.01]],
    [G.GURUN]: [['rock', 0.03], ['crystal', 0.004]],
    [G.RAWA]: [['reed', 0.28], ['clay', 0.14]],
    [G.PANTAI]: [['reed', 0.12], ['clay', 0.06]],
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!farFromHome(x, y, 3.5)) continue;
    const odds = ODDS[ground[idx(x, y)]];
    if (!odds) continue;
    let r = rng.next();
    for (const [t, p] of odds) { if (r < p) { put(x, y, t); break; } r -= p; }
  }
  const free = (x: number, y: number) => inb(x, y) && !isBlocked(ground[idx(x, y)]) && !obj[idx(x, y)] && farFromHome(x, y, 3.5);
  // guarantee a few trees, bushes and rocks reasonably near home so a newborn can survive
  const near: [ObjType, number][] = [['tree', 6], ['bush', 4], ['rock', 3], ['reed', 2], ['clay', 1]];
  for (const [t, c] of near) {
    let placed = 0, g = 0;
    while (placed < c && g++ < 300) {
      const x = CX + rng.range(-8, 8), y = CY + rng.range(-7, 7);
      if (free(x, y) && farFromHome(x, y, 5)) { put(x, y, t); placed++; }
    }
  }
  let crystals = 0, tries = 0;
  while (crystals < 3 && tries++ < 800) {
    const x = rng.int(W), y = rng.int(H);
    if (free(x, y) && farFromHome(x, y, 13) && !farFromHome(x, y, 30)) { put(x, y, 'crystal'); crystals++; }
  }
  return { ground, obj, st, seen };
}

export function walkable(w: World, x: number, y: number): boolean {
  if (!inb(x, y)) return false;
  const i = idx(x, y);
  if (isBlocked(w.ground[i])) return false;
  const s = w.st[i];
  return !(s && s.t === 'wall');
}

// A* on 4-neighbour grid. Returns list of cell indices from (excluding) start to goal, or null.
export function findPath(w: World, sx: number, sy: number, gx: number, gy: number, adjacentOk = false): number[] | null {
  if (!inb(gx, gy)) return null;
  const start = idx(sx, sy), goal = idx(gx, gy);
  if (start === goal) return [];
  const n = W * H;
  const g = new Float32Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const heap: number[] = [];
  const f = new Float32Array(n);
  const push = (i: number) => {
    heap.push(i);
    let c = heap.length - 1;
    while (c > 0) { const p = (c - 1) >> 1; if (f[heap[p]] <= f[heap[c]]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; }
  };
  const pop = () => {
    const top = heap[0]; const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last; let c = 0;
      for (;;) {
        const l = 2 * c + 1, r = l + 1; let m = c;
        if (l < heap.length && f[heap[l]] < f[heap[m]]) m = l;
        if (r < heap.length && f[heap[r]] < f[heap[m]]) m = r;
        if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m;
      }
    }
    return top;
  };
  g[start] = 0; f[start] = Math.abs(gx - sx) + Math.abs(gy - sy); push(start);
  const goalOk = walkable(w, gx, gy);
  while (heap.length) {
    const cur = pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % W, cy = (cur / W) | 0;
    const atGoal = cur === goal || (adjacentOk && !goalOk && Math.abs(cx - gx) + Math.abs(cy - gy) === 1);
    if (atGoal) {
      const out: number[] = [];
      let c = cur;
      while (c !== start) { out.push(c); c = from[c]; }
      return out.reverse();
    }
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of nb) {
      const nx = cx + dx, ny = cy + dy;
      if (!inb(nx, ny)) continue;
      const ni = idx(nx, ny);
      if (closed[ni]) continue;
      if (!walkable(w, nx, ny) && !(ni === goal && adjacentOk)) continue;
      if (ni === goal && !goalOk) continue;
      const ng = g[cur] + 1;
      if (ng < g[ni]) { g[ni] = ng; from[ni] = cur; f[ni] = ng + Math.abs(gx - nx) + Math.abs(gy - ny); push(ni); }
    }
  }
  return null;
}

/** A* with a custom cost per cell (0 = impassable). Used by tribes, armies and traders. */
export function findPathWith(sx: number, sy: number, gx: number, gy: number, cost: (i: number) => number, maxNodes = 9000): number[] | null {
  if (!inb(gx, gy) || !inb(sx, sy)) return null;
  const start = idx(sx, sy), goal = idx(gx, gy);
  if (start === goal) return [];
  const n = W * H;
  const g = new Float32Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const f = new Float32Array(n);
  const heap: number[] = [];
  const push = (i: number) => { heap.push(i); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (f[heap[p]] <= f[heap[c]]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => {
    const top = heap[0]; const last = heap.pop()!;
    if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && f[heap[l]] < f[heap[m]]) m = l; if (r < heap.length && f[heap[r]] < f[heap[m]]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } }
    return top;
  };
  g[start] = 0; f[start] = Math.abs(gx - sx) + Math.abs(gy - sy); push(start);
  let seen = 0;
  while (heap.length) {
    const cur = pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (++seen > maxNodes) return null;
    if (cur === goal) { const out: number[] = []; let c = cur; while (c !== start) { out.push(c); c = from[c]; } return out.reverse(); }
    const cx = cur % W, cy = (cur / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (!inb(nx, ny)) continue;
      const ni = idx(nx, ny);
      if (closed[ni]) continue;
      const c = ni === goal ? 1 : cost(ni);
      if (c <= 0) continue;
      const ng = g[cur] + c;
      if (ng < g[ni]) { g[ni] = ng; from[ni] = cur; f[ni] = ng + Math.abs(gx - nx) + Math.abs(gy - ny); push(ni); }
    }
  }
  return null;
}
