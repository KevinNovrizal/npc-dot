import type { Rng } from './rng';
import { CX, CY, H, W, idx, inb, isBlocked, type StructType, type World } from './world';

export interface Rect { x: number; y: number; w: number; h: number }
export interface Blueprint { rooms: Rect[]; beds: number; chests: number; benches: number; farms: number; wallMat: string; rev: number; pen?: Rect | null }

export const FARM_ORIGIN = { x: CX - 7, y: CY + 4 };
export const MAX_FARMS = 6;

export function initialBlueprint(): Blueprint {
  return { rooms: [{ x: CX - 2, y: CY - 2, w: 5, h: 4 }], beds: 1, chests: 1, benches: 1, farms: 2, wallMat: 'kayu', rev: 1 };
}

export function farmCells(n: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < Math.min(n, MAX_FARMS); k++) out.push(idx(FARM_ORIGIN.x + (k % 3), FARM_ORIGIN.y + Math.floor(k / 3)));
  return out;
}


/** Turn a blueprint into the desired structure for every cell. */
export function planTiles(bp: Blueprint): Map<number, StructType> {
  const plan = new Map<number, StructType>();
  const union = new Set<number>();
  const prio = new Map<number, number>();
  bp.rooms.forEach((r, k) => {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      if (!inb(x, y)) continue;
      const i = idx(x, y);
      union.add(i);
      const border = x === r.x || y === r.y || x === r.x + r.w - 1 || y === r.y + r.h - 1;
      const p = k * 2 + (border ? 1 : 0);
      if (!prio.has(i) || prio.get(i)! > p) prio.set(i, p);
    }
  });
  const isWall = (i: number) => {
    const x = i % W, y = (i / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      if (!inb(x + dx, y + dy) || !union.has(idx(x + dx, y + dy))) return true;
    }
    return false;
  };
  const interior: number[] = [];
  for (const i of union) {
    if (isWall(i)) plan.set(i, 'wall');
    else { plan.set(i, 'floor'); interior.push(i); }
  }
  // door: closest wall cell to the bottom middle of the first room with an inside and an outside neighbour
  const r0 = bp.rooms[0];
  const dx0 = r0.x + Math.floor(r0.w / 2), dy0 = r0.y + r0.h - 1;
  let door = -1, best = Infinity;
  for (const [i, t] of plan) {
    if (t !== 'wall') continue;
    const x = i % W, y = (i / W) | 0;
    const n4 = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [x + a, y + b]);
    const out = n4.some(([a, b]) => inb(a, b) && !union.has(idx(a, b)));
    const inn = n4.some(([a, b]) => inb(a, b) && plan.get(idx(a, b)) === 'floor');
    const corner = [[1, 0], [-1, 0]].every(([a]) => plan.get(idx(x + a, y)) === 'wall') || [[0, 1], [0, -1]].every(([, b]) => plan.get(idx(x, y + b)) === 'wall');
    if (!out || !inn || !corner) continue;
    const d = Math.abs(x - dx0) + Math.abs(y - dy0) * 1.5;
    if (d < best) { best = d; door = i; }
  }
  let doorInside = -1;
  if (door >= 0) {
    plan.set(door, 'door');
    const x = door % W, y = (door / W) | 0;
    for (const [a, b] of [[0, -1], [0, 1], [1, 0], [-1, 0]]) if (plan.get(idx(x + a, y + b)) === 'floor') { doorInside = idx(x + a, y + b); break; }
  }
  interior.sort((a, b) => prio.get(a)! - prio.get(b)! || a - b);
  const slots = interior.filter((i) => i !== doorInside);
  const furniture: StructType[] = [];
  for (let k = 0; k < bp.chests; k++) furniture.push('chest');
  for (let k = 0; k < bp.benches; k++) furniture.push('bench');
  for (let k = 0; k < bp.beds; k++) furniture.push('bed');
  furniture.forEach((f, k) => { if (k < slots.length) plan.set(slots[k], f); });
  for (const i of farmCells(bp.farms)) if (!plan.has(i)) plan.set(i, 'farm');
  if (bp.pen) {
    const p = bp.pen;
    const gx = p.x + Math.floor(p.w / 2);
    for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) {
      const border = x === p.x || y === p.y || x === p.x + p.w - 1 || y === p.y + p.h - 1;
      if (!border || !inb(x, y) || plan.has(idx(x, y))) continue;
      if (y === p.y && x === gx) continue; // gate
      plan.set(idx(x, y), 'fence');
    }
  }
  return plan;
}

export function capacity(bp: Blueprint): number {
  const plan = planTiles(bp);
  let n = 0;
  for (const t of plan.values()) if (t !== 'wall' && t !== 'door' && t !== 'farm') n++;
  return n - 1;
}

export function need(bp: Blueprint): number {
  return bp.beds + bp.chests + bp.benches + 2;
}

function validRect(w: World, r: Rect): boolean {
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    if (!inb(x, y) || x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return false;
    const i = idx(x, y);
    if (isBlocked(w.ground[i])) return false;
    const o = w.obj[i];
    if (o && (o.t === 'rock' || o.t === 'crystal' || o.t === 'clay')) return false;
    if (x >= FARM_ORIGIN.x - 1 && x <= FARM_ORIGIN.x + 3 && y >= FARM_ORIGIN.y - 1 && y <= FARM_ORIGIN.y + 2) return false;
  }
  return true;
}

/** Design several candidate houses and keep the smallest one that fits every need. */
export function redesign(w: World, bp: Blueprint, rng: Rng): { bp: Blueprint; why: string } | null {
  const want = need(bp);
  if (capacity(bp) >= want) return null;
  let bestBp: Blueprint | null = null, bestScore = -Infinity, bestWhy = '';
  for (let c = 0; c < 24; c++) {
    const rooms = bp.rooms.map((r) => ({ ...r }));
    let why = '';
    if (rng.chance(0.5)) {
      const r = rng.pick(rooms);
      const side = rng.int(4);
      if (side === 0) r.w += 1; else if (side === 1) { r.x -= 1; r.w += 1; } else if (side === 2) r.h += 1; else { r.y -= 1; r.h += 1; }
      why = `memperluas ruangan jadi ${r.w - 2}×${r.h - 2}`;
    } else {
      const r = rng.pick(rooms);
      const nw = rng.range(4, 6), nh = rng.range(4, 6);
      const side = rng.int(4);
      let nr: Rect;
      if (side === 0) nr = { x: r.x + r.w - 1, y: r.y + rng.range(-1, 1), w: nw, h: nh };
      else if (side === 1) nr = { x: r.x - nw + 1, y: r.y + rng.range(-1, 1), w: nw, h: nh };
      else if (side === 2) nr = { x: r.x + rng.range(-1, 1), y: r.y + r.h - 1, w: nw, h: nh };
      else nr = { x: r.x + rng.range(-1, 1), y: r.y - nh + 1, w: nw, h: nh };
      rooms.push(nr);
      why = `menambah ruangan baru ${nw - 2}×${nh - 2}`;
    }
    if (!rooms.every((r) => validRect(w, r))) continue;
    const cand: Blueprint = { ...bp, rooms, rev: bp.rev + 1 };
    const cap = capacity(cand);
    let area = 0;
    for (const t of planTiles(cand).values()) if (t !== 'farm') area++;
    const fits = cap >= want;
    const score = (fits ? 1000 : cap * 10) - area - (rooms.length - bp.rooms.length) * 2 + rng.next();
    if (score > bestScore) { bestScore = score; bestBp = cand; bestWhy = why; }
  }
  if (!bestBp) return null;
  return { bp: bestBp, why: bestWhy };
}

/** Find room for an animal pen near the house that does not overlap anything planned. */
export function placePen(w: World, bp: Blueprint): Rect | null {
  const plan = planTiles(bp);
  const h = houseCenter(bp);
  const cands: Rect[] = [];
  for (const [dx, dy] of [[4, 3], [4, -6], [-11, -6], [-4, 7], [5, 6], [-12, 2], [6, -2]]) cands.push({ x: Math.round(h.x + dx), y: Math.round(h.y + dy), w: 7, h: 6 });
  for (const r of cands) {
    let ok = true;
    for (let y = r.y; y < r.y + r.h && ok; y++) for (let x = r.x; x < r.x + r.w && ok; x++) {
      if (!inb(x, y) || x < 1 || y < 1 || x >= W - 1 || y >= H - 1) { ok = false; break; }
      const i = idx(x, y);
      if (isBlocked(w.ground[i]) || plan.has(i) || w.st[i]) ok = false;
      const o = w.obj[i];
      if (o && (o.t === 'rock' || o.t === 'crystal' || o.t === 'clay')) ok = false;
    }
    if (ok) return r;
  }
  return null;
}

export function houseCenter(bp: Blueprint): { x: number; y: number } {
  const r = bp.rooms[0];
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

