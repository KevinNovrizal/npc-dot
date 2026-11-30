import { Rng } from './rng';

export const W = 44;
export const H = 30;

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
export type StructType = 'wall' | 'floor' | 'door' | 'bed' | 'chest' | 'bench' | 'farm' | 'device' | 'fence';
export interface Struct { t: StructType; mat: string; crop: number }

export interface World {
  ground: number[]; // 0 grass, 1 sand, 2 water
  obj: (Obj | null)[];
  st: (Struct | null)[];
  seen: number[]; // 0/1
}

export const idx = (x: number, y: number) => y * W + x;
export const inb = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
export const CX = Math.floor(W / 2);
export const CY = Math.floor(H / 2);

export function genWorld(rng: Rng): World {
  const n = W * H;
  const ground = new Array(n).fill(0);
  const obj: (Obj | null)[] = new Array(n).fill(null);
  const st: (Struct | null)[] = new Array(n).fill(null);
  const seen = new Array(n).fill(0);
  const farFromHome = (x: number, y: number, d: number) => Math.hypot(x - CX, y - CY) > d;

  // lakes
  const lakes = 3 + rng.int(2);
  for (let l = 0; l < lakes; l++) {
    let lx = 0, ly = 0;
    do { lx = rng.int(W); ly = rng.int(H); } while (!farFromHome(lx, ly, 9));
    const r = 2 + rng.next() * 2.6;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const d = Math.hypot((x - lx) * 0.9, y - ly) + (rng.next() - 0.5) * 0.9;
      const i = idx(x, y);
      if (d < r) ground[i] = 2;
      else if (d < r + 1.4 && ground[i] === 0) ground[i] = 1;
    }
  }
  const free = (x: number, y: number) => inb(x, y) && ground[idx(x, y)] !== 2 && !obj[idx(x, y)] && farFromHome(x, y, 3.5);
  const cluster = (t: ObjType, count: number, spread: number, minD: number, each: number) => {
    for (let c = 0; c < count; c++) {
      let cx = 0, cy = 0, tries = 0;
      do { cx = rng.int(W); cy = rng.int(H); tries++; } while ((!free(cx, cy) || !farFromHome(cx, cy, minD)) && tries < 200);
      for (let k = 0; k < each; k++) {
        const x = Math.round(cx + (rng.next() + rng.next() - 1) * spread);
        const y = Math.round(cy + (rng.next() + rng.next() - 1) * spread);
        if (free(x, y)) obj[idx(x, y)] = { t, amt: OBJ_AMT[t] };
      }
    }
  };
  cluster('tree', 5, 4, 5, 16);
  cluster('rock', 3, 2.5, 7, 7);
  cluster('bush', 6, 2, 4, 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = idx(x, y);
    if (ground[i] === 1 && !obj[i] && farFromHome(x, y, 3.5)) {
      const r = rng.next();
      if (r < 0.28) obj[i] = { t: 'reed', amt: OBJ_AMT.reed };
      else if (r < 0.4) obj[i] = { t: 'clay', amt: OBJ_AMT.clay };
    }
  }
  let crystals = 0, tries = 0;
  while (crystals < 5 && tries++ < 500) {
    const x = rng.int(W), y = rng.int(H);
    if (free(x, y) && farFromHome(x, y, 13)) { obj[idx(x, y)] = { t: 'crystal', amt: OBJ_AMT.crystal }; crystals++; }
  }
  // guarantee a few trees, bushes and rocks reasonably near home so a newborn can survive
  const near: [ObjType, number][] = [['tree', 4], ['bush', 3], ['rock', 2], ['reed', 2]];
  for (const [t, c] of near) {
    let placed = 0, g = 0;
    while (placed < c && g++ < 300) {
      const x = CX + rng.range(-8, 8), y = CY + rng.range(-7, 7);
      if (free(x, y) && farFromHome(x, y, 5)) { obj[idx(x, y)] = { t, amt: OBJ_AMT[t] }; placed++; }
    }
  }
  return { ground, obj, st, seen };
}

export function walkable(w: World, x: number, y: number): boolean {
  if (!inb(x, y)) return false;
  const i = idx(x, y);
  if (w.ground[i] === 2) return false;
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
