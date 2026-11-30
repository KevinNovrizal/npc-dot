import type { WorldState } from '../types';

/**
 * 1 m navigation grid + A* (8-neighbour, no corner cutting) + string pulling + LRU path cache.
 * Derived from WorldState (walls/furniture) — rebuilt on load, never saved.
 */
export class NavGrid {
  readonly w: number;
  readonly h: number;
  readonly blocked: Uint8Array;
  private g: Float32Array;
  private f: Float32Array;
  private parent: Int32Array;
  private stamp: Uint32Array;
  private closed: Uint32Array;
  private gen = 1;
  private heap: Int32Array;
  private heapSize = 0;
  private heapPos: Int32Array;
  private cache = new Map<string, number[]>();
  private cacheLimit = 3000;
  stats = { searches: 0, cacheHits: 0, expanded: 0, failures: 0 };

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    const n = w * h;
    this.blocked = new Uint8Array(n);
    this.g = new Float32Array(n);
    this.f = new Float32Array(n);
    this.parent = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.heap = new Int32Array(n);
    this.heapPos = new Int32Array(n);
  }

  static fromWorld(state: WorldState): NavGrid {
    const nav = new NavGrid(state.width, state.height);
    for (const b of state.buildings) {
      for (const s of b.walls) {
        const x1 = Math.min(s.x1, s.x2), x2 = Math.max(s.x1, s.x2);
        const y1 = Math.min(s.y1, s.y2), y2 = Math.max(s.y1, s.y2);
        for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) nav.block(x, y);
      }
      for (const f of b.furniture) {
        if (!f.blocks) continue;
        for (let y = f.rect.y; y < f.rect.y + f.rect.h; y++)
          for (let x = f.rect.x; x < f.rect.x + f.rect.w; x++) nav.block(x, y);
      }
    }
    return nav;
  }

  block(x: number, y: number) {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.blocked[y * this.w + x] = 1;
  }
  walkableCell(cx: number, cy: number): boolean {
    return cx >= 0 && cy >= 0 && cx < this.w && cy < this.h && this.blocked[cy * this.w + cx] === 0;
  }
  walkable(x: number, y: number): boolean {
    return this.walkableCell(Math.floor(x), Math.floor(y));
  }

  /** Nearest walkable cell to a metre position (spiral search). */
  nearestWalkable(x: number, y: number): [number, number] {
    const cx = Math.floor(x), cy = Math.floor(y);
    if (this.walkableCell(cx, cy)) return [cx, cy];
    for (let r = 1; r < 12; r++) {
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          if (this.walkableCell(cx + dx, cy + dy)) return [cx + dx, cy + dy];
        }
    }
    return [cx, cy];
  }

  /** Line of sight between two metre points, conservative (samples every 0.2 m with a small radius). */
  lineOfSight(x0: number, y0: number, x1: number, y1: number): boolean {
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(len / 0.2));
    const r = 0.3;
    for (let i = 0; i <= steps; i++) {
      const x = x0 + (dx * i) / steps, y = y0 + (dy * i) / steps;
      if (!this.walkable(x - r, y - r) || !this.walkable(x + r, y - r) || !this.walkable(x - r, y + r) || !this.walkable(x + r, y + r)) return false;
    }
    return true;
  }

  private push(i: number) {
    let k = this.heapSize++;
    const f = this.f;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (f[this.heap[p]] <= f[i]) break;
      this.heap[k] = this.heap[p];
      this.heapPos[this.heap[k]] = k;
      k = p;
    }
    this.heap[k] = i;
    this.heapPos[i] = k;
  }
  private decrease(i: number) {
    let k = this.heapPos[i];
    const f = this.f;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (f[this.heap[p]] <= f[i]) break;
      this.heap[k] = this.heap[p];
      this.heapPos[this.heap[k]] = k;
      k = p;
    }
    this.heap[k] = i;
    this.heapPos[i] = k;
  }
  private pop(): number {
    const top = this.heap[0];
    const last = this.heap[--this.heapSize];
    let k = 0;
    const f = this.f;
    const n = this.heapSize;
    while (true) {
      let c = 2 * k + 1;
      if (c >= n) break;
      if (c + 1 < n && f[this.heap[c + 1]] < f[this.heap[c]]) c++;
      if (f[this.heap[c]] >= f[last]) break;
      this.heap[k] = this.heap[c];
      this.heapPos[this.heap[k]] = k;
      k = c;
    }
    this.heap[k] = last;
    this.heapPos[last] = k;
    return top;
  }

  /** Returns cell path (flat [cx,cy,...]) or null. */
  private astar(sx: number, sy: number, gx: number, gy: number): number[] | null {
    const w = this.w;
    const start = sy * w + sx, goal = gy * w + gx;
    if (this.blocked[start] || this.blocked[goal]) return null;
    this.stats.searches++;
    const gen = ++this.gen;
    this.heapSize = 0;
    const g = this.g, f = this.f, parent = this.parent, stamp = this.stamp, closed = this.closed, bl = this.blocked;
    const h = (i: number) => {
      const dx = Math.abs((i % w) - gx), dy = Math.abs(((i / w) | 0) - gy);
      return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy);
    };
    stamp[start] = gen; g[start] = 0; f[start] = h(start); parent[start] = -1;
    this.push(start);
    let expanded = 0;
    while (this.heapSize > 0) {
      const cur = this.pop();
      if (cur === goal) break;
      closed[cur] = gen;
      expanded++;
      const cx = cur % w, cy = (cur / w) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= this.h) continue;
          const ni = ny * w + nx;
          if (bl[ni] || closed[ni] === gen) continue;
          if (dx && dy && (bl[cy * w + nx] || bl[ny * w + cx])) continue; // no corner cutting
          const ng = g[cur] + (dx && dy ? Math.SQRT2 : 1);
          if (stamp[ni] !== gen) {
            stamp[ni] = gen; g[ni] = ng; f[ni] = ng + h(ni); parent[ni] = cur;
            this.push(ni);
          } else if (ng < g[ni]) {
            g[ni] = ng; f[ni] = ng + h(ni); parent[ni] = cur;
            this.decrease(ni);
          }
        }
      }
    }
    this.stats.expanded += expanded;
    if (stamp[goal] !== gen) { this.stats.failures++; return null; }
    const out: number[] = [];
    for (let i = goal; i !== -1; i = parent[i]) out.push(i % w, (i / w) | 0);
    // reverse pairs
    const res: number[] = [];
    for (let k = out.length - 2; k >= 0; k -= 2) res.push(out[k], out[k + 1]);
    return res;
  }

  /** Smoothed metre path from (x0,y0) to (x1,y1). Flat [x,y,...] not including the start. null if unreachable. */
  findPath(x0: number, y0: number, x1: number, y1: number): number[] | null {
    const [sx, sy] = this.nearestWalkable(x0, y0);
    const [gx, gy] = this.nearestWalkable(x1, y1);
    const key = `${sx},${sy}|${gx},${gy}`;
    let cells = this.cache.get(key);
    if (cells) {
      this.stats.cacheHits++;
      this.cache.delete(key);
      this.cache.set(key, cells); // LRU refresh
    } else {
      const raw = this.astar(sx, sy, gx, gy);
      if (!raw) return null;
      cells = this.smooth(raw);
      this.cache.set(key, cells);
      if (this.cache.size > this.cacheLimit) this.cache.delete(this.cache.keys().next().value as string);
    }
    const pts = cells.slice();
    // replace final waypoint with the exact target when it is in that cell
    if (this.walkable(x1, y1)) {
      if (pts.length >= 2 && Math.floor(x1) === gx && Math.floor(y1) === gy) { pts[pts.length - 2] = x1; pts[pts.length - 1] = y1; }
      else pts.push(x1, y1);
    }
    return pts;
  }

  /** String pulling on cell centres. Returns metre coords (cell centres), excluding the first cell. */
  private smooth(cells: number[]): number[] {
    const n = cells.length / 2;
    const res: number[] = [];
    if (n <= 1) return [cells[0] + 0.5, cells[1] + 0.5];
    let anchor = 0;
    let i = 1;
    while (i < n) {
      let j = i;
      // extend as far as visible from anchor
      while (j + 1 < n && this.lineOfSight(cells[anchor * 2] + 0.5, cells[anchor * 2 + 1] + 0.5, cells[(j + 1) * 2] + 0.5, cells[(j + 1) * 2 + 1] + 0.5)) j++;
      res.push(cells[j * 2] + 0.5, cells[j * 2 + 1] + 0.5);
      anchor = j;
      i = j + 1;
    }
    return res;
  }

  clearCache() { this.cache.clear(); }
}

export function pathLength(x: number, y: number, path: number[]): number {
  let len = 0, px = x, py = y;
  for (let i = 0; i < path.length; i += 2) { len += Math.hypot(path[i] - px, path[i + 1] - py); px = path[i]; py = path[i + 1]; }
  return len;
}
