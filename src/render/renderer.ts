import type { Simulation } from '../engine/sim';
import type { Furniture, Npc } from '../engine/types';
import { darkness } from '../engine/core/clock';
import { Camera } from './camera';

export type Overlay = 'none' | 'traffic' | 'occupancy' | 'mood' | 'economy';

const STYLE: Record<Furniture['kind'], { fill: string; stroke?: string; round?: number }> = {
  bed: { fill: '#ffffff', stroke: '#c8c0b2', round: 0.25 },
  shower: { fill: '#d4e6ef', stroke: '#a9c3d0', round: 0.15 },
  toilet: { fill: '#ffffff', stroke: '#b9c4cc', round: 0.4 },
  fridge: { fill: '#eef2f4', stroke: '#aab4bb', round: 0.1 },
  table: { fill: '#dccab0', stroke: '#b8a184', round: 0.2 },
  sofa: { fill: '#bcc7d8', stroke: '#93a0b6', round: 0.35 },
  bookshelf: { fill: '#b89f80', stroke: '#8f7759', round: 0.05 },
  desk: { fill: '#dcd6ca', stroke: '#b0a796', round: 0.1 },
  shelf: { fill: '#cddccf', stroke: '#9fb5a4', round: 0.05 },
  counter: { fill: '#d3c6b0', stroke: '#ab9b80', round: 0.1 },
  stove: { fill: '#a3abb4', stroke: '#7d858f', round: 0.1 },
  bench: { fill: '#bba384', stroke: '#957c5d', round: 0.2 },
  tree: { fill: '#a8cd99', stroke: '#86b277', round: 1 },
  pond: { fill: '#bfdcea', stroke: '#93c0d6', round: 3 },
  sink: { fill: '#e8eff3', stroke: '#b5c3cc', round: 0.2 },
  tv: { fill: '#5d6574', round: 0.1 },
  plant: { fill: '#93c28b', round: 1 },
  rug: { fill: '#eaddcc', round: 0.3 },
};

function rr(p: Path2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  p.moveTo(x + r, y);
  p.arcTo(x + w, y, x + w, y + h, r);
  p.arcTo(x + w, y + h, x, y + h, r);
  p.arcTo(x, y + h, x, y, r);
  p.arcTo(x, y, x + w, y, r);
  p.closePath();
}

interface StaticLayer {
  streets: Path2D;
  lanes: Path2D;
  lots: Path2D;
  floors: Map<string, Path2D>;
  furniture: { style: (typeof STYLE)[Furniture['kind']]; path: Path2D }[];
  walls: Path2D;
  doors: Path2D;
  interiors: Path2D;
  treeTops: Path2D;
}

export class Renderer {
  ctx: CanvasRenderingContext2D;
  cam = new Camera();
  dpr = 1;
  overlay: Overlay = 'none';
  selectedNpc: number | null = null;
  selectedBuilding: number | null = null;
  private layer: StaticLayer;

  constructor(public canvas: HTMLCanvasElement, public sim: Simulation) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.layer = this.buildStatic();
  }

  setSim(sim: Simulation) { this.sim = sim; this.layer = this.buildStatic(); }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2.5, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
    this.cam.resize(r.width, r.height);
  }

  /** Batch all static geometry into a few Path2D objects grouped by style (few draw calls per frame). */
  private buildStatic(): StaticLayer {
    const st = this.sim.state;
    const streets = new Path2D(), lanes = new Path2D(), lots = new Path2D(), walls = new Path2D(), doors = new Path2D(), interiors = new Path2D(), treeTops = new Path2D();
    streets.rect(0, 50, st.width, 8);
    streets.rect(80, 0, 8, st.height);
    for (let x = 2; x < st.width; x += 5) if (x < 79 || x > 89) { lanes.moveTo(x, 54); lanes.lineTo(x + 2.4, 54); }
    for (let y = 2; y < st.height; y += 5) if (y < 49 || y > 59) { lanes.moveTo(84, y); lanes.lineTo(84, y + 2.4); }
    const floors = new Map<string, Path2D>();
    const furnMap = new Map<string, { style: (typeof STYLE)[Furniture['kind']]; path: Path2D }>();
    for (const b of st.buildings) {
      if (b.type !== 'park') { lots.rect(b.rect.x - 0.6, b.rect.y - 0.6, b.rect.w + 1.2, b.rect.h + 1.2); interiors.rect(b.rect.x, b.rect.y, b.rect.w, b.rect.h); }
      for (const r of b.rooms) {
        let p = floors.get(r.floor);
        if (!p) { p = new Path2D(); floors.set(r.floor, p); }
        p.rect(r.rect.x, r.rect.y, r.rect.w, r.rect.h);
      }
      for (const f of b.furniture) {
        const style = STYLE[f.kind];
        let e = furnMap.get(f.kind);
        if (!e) { e = { style, path: new Path2D() }; furnMap.set(f.kind, e); }
        const { x, y, w, h } = f.rect;
        if (f.kind === 'tree') {
          e.path.moveTo(x + w / 2 + w * 0.62, y + h / 2);
          e.path.arc(x + w / 2, y + h / 2, w * 0.62, 0, Math.PI * 2);
          treeTops.moveTo(x + w / 2 + w * 0.25 - 0.2, y + h / 2 - 0.3);
          treeTops.arc(x + w / 2 - 0.2, y + h / 2 - 0.3, w * 0.25, 0, Math.PI * 2);
        } else if (f.kind === 'plant') {
          e.path.moveTo(x + 0.85, y + 0.5);
          e.path.arc(x + 0.5, y + 0.5, 0.35, 0, Math.PI * 2);
        } else rr(e.path, x + 0.1, y + 0.1, w - 0.2, h - 0.2, style.round ?? 0.1);
      }
      for (const s of b.walls) {
        walls.moveTo(s.x1 + 0.5, s.y1 + 0.5);
        walls.lineTo(s.x2 + 0.5, s.y2 + 0.5);
      }
      for (const d of b.doors) { doors.moveTo(d.x + 0.45, d.y); doors.arc(d.x, d.y, 0.45, 0, Math.PI * 2); }
    }
    const order: Furniture['kind'][] = ['rug', 'pond', 'tree', 'bed', 'sofa', 'table', 'desk', 'counter', 'shelf', 'bookshelf', 'stove', 'fridge', 'shower', 'toilet', 'sink', 'tv', 'bench', 'plant'];
    const furniture = order.filter((k) => furnMap.has(k)).map((k) => furnMap.get(k)!);
    return { streets, lanes, lots, floors, furniture, walls, doors, interiors, treeTops };
  }

  draw(alpha: number) {
    const { ctx, cam, dpr, sim } = this;
    const st = sim.state;
    const L = this.layer;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#d9d7d0';
    ctx.fillRect(0, 0, cam.w, cam.h);
    const z = cam.zoom;
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (cam.w / 2 - cam.x * z), dpr * (cam.h / 2 - cam.y * z));

    // ground
    ctx.fillStyle = '#eeede8';
    ctx.fillRect(0, 0, st.width, st.height);
    ctx.fillStyle = '#e1dfd8';
    ctx.fill(L.streets);
    ctx.strokeStyle = '#fbfaf7';
    ctx.lineWidth = 0.25;
    ctx.stroke(L.lanes);
    ctx.fillStyle = 'rgba(60,60,70,0.07)';
    ctx.fill(L.lots);
    ctx.fillStyle = '#ffffff';
    ctx.fill(L.interiors);
    for (const [color, p] of L.floors) { ctx.fillStyle = color; ctx.fill(p); }

    // overlays under furniture
    if (this.overlay === 'occupancy' || this.overlay === 'economy') this.drawBuildingOverlay();
    if (this.overlay === 'traffic') this.drawTraffic();

    for (const f of L.furniture) {
      ctx.fillStyle = f.style.fill;
      ctx.fill(f.path);
      if (f.style.stroke && z > 2.5) { ctx.strokeStyle = f.style.stroke; ctx.lineWidth = 0.08; ctx.stroke(f.path); }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fill(L.treeTops);
    ctx.strokeStyle = '#4a505c';
    ctx.lineWidth = 0.36;
    ctx.lineCap = 'square';
    ctx.stroke(L.walls);
    ctx.fillStyle = '#7a8bd1';
    if (z > 3) ctx.fill(L.doors);

    // selected building highlight
    if (this.selectedBuilding !== null) {
      const b = st.buildings[this.selectedBuilding];
      ctx.strokeStyle = '#5b6ee1';
      ctx.lineWidth = Math.max(0.3, 2 / z);
      ctx.setLineDash([1, 0.6]);
      ctx.strokeRect(b.rect.x - 0.5, b.rect.y - 0.5, b.rect.w + 1, b.rect.h + 1);
      ctx.setLineDash([]);
    }

    // night: dark outdoors, warm lit interiors
    const dark = darkness(st.t);
    if (dark > 0) {
      ctx.fillStyle = `rgba(18,28,58,${0.42 * dark})`;
      const night = new Path2D();
      night.rect(-50, -50, st.width + 100, st.height + 100);
      night.addPath(L.interiors);
      ctx.fill(night, 'evenodd');
      ctx.fillStyle = `rgba(255,200,120,${0.1 * dark})`;
      ctx.fill(L.interiors);
    }

    // selected path preview
    const sel = this.selectedNpc !== null ? st.npcs[this.selectedNpc] : null;
    if (sel && sel.path.length > sel.pathIdx) {
      ctx.strokeStyle = 'rgba(91,110,225,0.7)';
      ctx.lineWidth = Math.max(0.15, 1.5 / z);
      ctx.setLineDash([0.6, 0.5]);
      ctx.beginPath();
      ctx.moveTo(sel.x, sel.y);
      for (let i = sel.pathIdx; i < sel.path.length; i += 2) ctx.lineTo(sel.path[i], sel.path[i + 1]);
      ctx.stroke();
      ctx.setLineDash([]);
      const ex = sel.path[sel.path.length - 2], ey = sel.path[sel.path.length - 1];
      ctx.fillStyle = 'rgba(91,110,225,0.85)';
      ctx.beginPath(); ctx.arc(ex, ey, Math.max(0.3, 3 / z), 0, Math.PI * 2); ctx.fill();
    }

    this.drawNpcs(alpha);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawLabels(alpha);
  }

  npcPos(n: Npc, alpha: number): [number, number] {
    return [n.px + (n.x - n.px) * alpha, n.py + (n.y - n.py) * alpha];
  }

  private drawNpcs(alpha: number) {
    const { ctx, cam } = this;
    const st = this.sim.state;
    const z = cam.zoom;
    const r = Math.max(0.42, 2.6 / z);
    const v = cam.viewRect();
    const outline = Math.max(0.1, 0.9 / z);
    for (const n of st.npcs) {
      const [x, y] = this.npcPos(n, alpha);
      if (x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1) continue;
      const a = n.action;
      const sleeping = a?.def === 'sleep' && a.phase === 'perform';
      const walking = a?.phase === 'travel' && n.path.length > n.pathIdx;
      ctx.globalAlpha = sleeping ? 0.55 : 1;
      if (walking && z > 3) {
        const dx = n.x - n.px, dy = n.y - n.py;
        const d = Math.hypot(dx, dy);
        if (d > 0.0001) {
          ctx.strokeStyle = 'rgba(40,40,60,0.18)';
          ctx.lineWidth = r * 0.9;
          ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - (dx / d) * r * 1.6, y - (dy / d) * r * 1.6); ctx.stroke();
        }
      }
      ctx.fillStyle = this.overlay === 'mood' ? moodColor(n.mood) : n.color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = outline;
      ctx.stroke();
      if (n.id === this.selectedNpc) {
        ctx.strokeStyle = '#5b6ee1';
        ctx.lineWidth = Math.max(0.16, 1.8 / z);
        ctx.beginPath(); ctx.arc(x, y, r + Math.max(0.35, 3 / z), 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawLabels(alpha: number) {
    const { ctx, cam } = this;
    const st = this.sim.state;
    const z = cam.zoom;
    if (z >= 2.6) {
      ctx.font = '600 11px Inter, system-ui, sans-serif';
      ctx.textBaseline = 'top';
      for (const b of st.buildings) {
        if (b.type === 'house' && z < 5) continue;
        const [sx, sy] = cam.toScreen(b.rect.x, b.rect.y);
        if (sx > cam.w || sy > cam.h || sx + b.rect.w * z < 0) continue;
        const text = b.name.toUpperCase();
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        const w = ctx.measureText(text).width;
        ctx.fillRect(sx + 3, sy - 15, w + 8, 14);
        ctx.fillStyle = '#5c6170';
        ctx.fillText(text, sx + 7, sy - 13);
      }
    }
    // speech bubbles
    if (z >= 6) {
      ctx.font = '500 11px Inter, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      for (const n of st.npcs) {
        if (!n.bubble) continue;
        const [wx, wy] = this.npcPos(n, alpha);
        const [sx, sy] = cam.toScreen(wx, wy);
        if (sx < -100 || sy < -40 || sx > cam.w + 100 || sy > cam.h + 40) continue;
        const text = n.bubble.text;
        const w = Math.min(160, ctx.measureText(text).width + 12);
        const bx = sx - w / 2, by = sy - 30;
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.strokeStyle = 'rgba(60,64,80,0.18)';
        ctx.lineWidth = 1;
        const p = new Path2D();
        rr(p, bx, by, w, 18, 8);
        p.moveTo(sx - 4, by + 18); p.lineTo(sx, by + 23); p.lineTo(sx + 4, by + 18);
        ctx.fill(p); ctx.stroke(p);
        ctx.fillStyle = '#30343f';
        ctx.fillText(text, bx + 6, by + 9, w - 12);
      }
    } else if (z >= 3.2) {
      // tiny talk indicators
      ctx.fillStyle = '#ffffff';
      for (const n of st.npcs) {
        if (!n.bubble) continue;
        const [wx, wy] = this.npcPos(n, alpha);
        const [sx, sy] = cam.toScreen(wx, wy);
        ctx.beginPath(); ctx.arc(sx + 5, sy - 6, 2.4, 0, Math.PI * 2); ctx.fill();
      }
    }
    // sleeping z's when zoomed in
    if (z >= 8) {
      ctx.fillStyle = 'rgba(90,100,140,0.8)';
      ctx.font = 'italic 600 10px Inter, system-ui, sans-serif';
      for (const n of st.npcs) {
        if (n.action?.def !== 'sleep' || n.action.phase !== 'perform') continue;
        const [sx, sy] = cam.toScreen(n.x, n.y);
        ctx.fillText('z', sx + 6, sy - 8);
      }
    }
  }

  private drawTraffic() {
    const { ctx } = this;
    const st = this.sim.state;
    const tr = st.traffic;
    let max = 1;
    for (let i = 0; i < tr.length; i++) if (tr[i] > max) max = tr[i];
    for (let i = 0; i < tr.length; i++) {
      const v = tr[i];
      if (v < 0.3) continue;
      const k = Math.min(1, Math.sqrt(v / max));
      ctx.fillStyle = `rgba(230,${Math.round(120 - k * 90)},60,${0.15 + k * 0.55})`;
      ctx.fillRect(i % st.width, Math.floor(i / st.width), 1, 1);
    }
  }

  private drawBuildingOverlay() {
    const { ctx } = this;
    const st = this.sim.state;
    const occ = new Array(st.buildings.length).fill(0);
    for (const n of st.npcs) if (n.buildingId !== null && n.action?.phase === 'perform') occ[n.buildingId]++;
    for (const b of st.buildings) {
      let k = 0;
      if (this.overlay === 'occupancy') k = Math.min(1, occ[b.id] / Math.max(4, b.capacity * 0.4 || b.unitIds.length * 2));
      else if (b.businessId !== null) {
        const biz = st.businesses[b.businessId];
        k = Math.min(1, biz.revenueToday / 1200);
      }
      if (k <= 0) continue;
      ctx.fillStyle = this.overlay === 'occupancy' ? `rgba(91,110,225,${0.12 + k * 0.4})` : `rgba(40,170,110,${0.12 + k * 0.45})`;
      ctx.fillRect(b.rect.x, b.rect.y, b.rect.w, b.rect.h);
    }
  }

  /** Hit test in screen px → npc id or building id. */
  pick(sx: number, sy: number, alpha: number): { npc: number | null; building: number | null } {
    const [wx, wy] = this.cam.toWorld(sx, sy);
    const st = this.sim.state;
    const maxD = Math.max(1, 16 / this.cam.zoom);
    let best: number | null = null, bd = maxD;
    for (const n of st.npcs) {
      const [x, y] = this.npcPos(n, alpha);
      const d = Math.hypot(x - wx, y - wy);
      if (d < bd) { bd = d; best = n.id; }
    }
    if (best !== null) return { npc: best, building: null };
    for (const b of st.buildings) {
      const r = b.rect;
      if (wx >= r.x && wx < r.x + r.w && wy >= r.y && wy < r.y + r.h) return { npc: null, building: b.id };
    }
    return { npc: null, building: null };
  }
}

function moodColor(m: number): string {
  const k = Math.max(0, Math.min(1, m / 100));
  return `hsl(${Math.round(k * 125)} 65% 48%)`;
}
