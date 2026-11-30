import { H, W, idx, inb, type Struct } from './sim/world';
import type { State } from './sim/sim';
import { seasonOf } from './sim/sim';
import { PX } from './terrain';
import type { Village } from './sim/civ';

/** Drawing for the wider world: territory, villages, people, armies, weather, fire and god effects. */

let terrCv: HTMLCanvasElement | null = null, terrCx: CanvasRenderingContext2D | null = null, terrSig = '';
export function hueMap(s: State): Map<number, number> {
  const tribeHue = new Map<number, number>();
  for (const t of s.civ.tribes) tribeHue.set(t.id, t.hue);
  const m = new Map<number, number>();
  for (const v of s.civ.villages) m.set(v.id, tribeHue.get(v.tribe) ?? 0);
  return m;
}

export function drawTerritory(ctx: CanvasRenderingContext2D, s: State, vh: Map<number, number>, x0: number, y0: number, x1: number, y1: number) {
  const c = s.civ;
  const sig = `${c.terrRev}|${c.villages.map((v) => `${v.id}:${v.tribe}`).join(',')}`;
  if (!terrCv) { terrCv = document.createElement('canvas'); terrCv.width = W * PX; terrCv.height = H * PX; terrCx = terrCv.getContext('2d')!; }
  if (sig !== terrSig) {
    terrSig = sig;
    const g = terrCx!;
    g.clearRect(0, 0, W * PX, H * PX);
    const tribe = new Map<number, number>();
    for (const v of c.villages) tribe.set(v.id, v.tribe);
    const own = (x: number, y: number) => (inb(x, y) ? tribe.get(c.terr[idx(x, y)]) ?? 0 : 0);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const vid = c.terr[idx(x, y)];
      if (!vid) continue;
      const hue = vh.get(vid) ?? 0, me = own(x, y);
      g.fillStyle = `hsla(${hue} 75% 50% / 0.17)`;
      g.fillRect(x * PX, y * PX, PX, PX);
      g.fillStyle = `hsla(${hue} 80% 38% / 0.9)`;
      if (own(x, y - 1) !== me) g.fillRect(x * PX, y * PX, PX, 1);
      if (own(x, y + 1) !== me) g.fillRect(x * PX, y * PX + PX - 1, PX, 1);
      if (own(x - 1, y) !== me) g.fillRect(x * PX, y * PX, 1, PX);
      if (own(x + 1, y) !== me) g.fillRect(x * PX + PX - 1, y * PX, 1, PX);
    }
  }
  const sm = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(terrCv, x0 * PX, y0 * PX, (x1 - x0) * PX, (y1 - y0) * PX, x0, y0, x1 - x0, y1 - y0);
  ctx.imageSmoothingEnabled = sm;
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** Tribe buildings. Returns true if it drew the struct. */
export function drawCivStruct(ctx: CanvasRenderingContext2D, st: Struct, x: number, y: number, hue: number, far: boolean, tier: number): boolean {
  if (st.own === undefined) return false;
  const roof = `hsl(${hue} 55% 45%)`, roofD = `hsl(${hue} 55% 33%)`;
  const wall = tier >= 2 ? '#d9d2c5' : '#c9a77c';
  if (far) {
    ctx.fillStyle = st.t === 'ladang' ? '#c9b07a' : st.t === 'balai' ? roofD : roof;
    ctx.fillRect(x + 0.1, y + 0.1, 0.8, 0.8);
    return true;
  }
  switch (st.t) {
    case 'ladang': {
      ctx.fillStyle = '#b99566'; ctx.fillRect(x + 0.04, y + 0.04, 0.92, 0.92);
      ctx.strokeStyle = '#8d6d45'; ctx.lineWidth = 0.05;
      for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(x + 0.1, y + k * 0.25); ctx.lineTo(x + 0.9, y + k * 0.25); ctx.stroke(); }
      const g = Math.max(0, Math.min(1, st.crop));
      if (g > 0.05) {
        ctx.fillStyle = g >= 0.95 ? '#e8c64a' : `hsl(${100 - g * 40} 50% ${38 + g * 10}%)`;
        for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) { ctx.beginPath(); ctx.arc(x + 0.2 + j * 0.3, y + 0.2 + k * 0.28, 0.05 + g * 0.08, 0, 7); ctx.fill(); }
      }
      return true;
    }
    case 'rumah': {
      ctx.fillStyle = 'rgba(30,30,30,0.18)'; ctx.fillRect(x + 0.18, y + 0.5, 0.76, 0.42);
      ctx.fillStyle = wall; ctx.fillRect(x + 0.14, y + 0.42, 0.72, 0.46);
      ctx.fillStyle = roof; ctx.beginPath(); ctx.moveTo(x + 0.04, y + 0.48); ctx.lineTo(x + 0.5, y + 0.1); ctx.lineTo(x + 0.96, y + 0.48); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#6b4a2e'; ctx.fillRect(x + 0.42, y + 0.62, 0.16, 0.26);
      return true;
    }
    case 'balai': {
      ctx.fillStyle = 'rgba(30,30,30,0.2)'; ctx.fillRect(x - 0.05, y + 0.45, 1.15, 0.6);
      ctx.fillStyle = wall; ctx.fillRect(x - 0.08, y + 0.35, 1.16, 0.62);
      ctx.fillStyle = roofD; ctx.beginPath(); ctx.moveTo(x - 0.2, y + 0.42); ctx.lineTo(x + 0.5, y - 0.12); ctx.lineTo(x + 1.2, y + 0.42); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#5a3d24'; ctx.fillRect(x + 0.38, y + 0.6, 0.24, 0.37);
      ctx.strokeStyle = '#3b2a1b'; ctx.lineWidth = 0.05; ctx.beginPath(); ctx.moveTo(x + 0.5, y - 0.12); ctx.lineTo(x + 0.5, y - 0.6); ctx.stroke();
      ctx.fillStyle = roof; ctx.beginPath(); ctx.moveTo(x + 0.5, y - 0.6); ctx.lineTo(x + 0.92, y - 0.48); ctx.lineTo(x + 0.5, y - 0.36); ctx.closePath(); ctx.fill();
      return true;
    }
    case 'kuil': {
      ctx.fillStyle = '#ece6da'; ctx.fillRect(x + 0.12, y + 0.4, 0.76, 0.52);
      ctx.fillStyle = '#d6b54c'; ctx.beginPath(); ctx.moveTo(x + 0.02, y + 0.44); ctx.lineTo(x + 0.5, y + 0.02); ctx.lineTo(x + 0.98, y + 0.44); ctx.closePath(); ctx.fill();
      ctx.fillStyle = roof; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.64, 0.12, 0, 7); ctx.fill();
      return true;
    }
    case 'menara': {
      ctx.fillStyle = '#8d8a85'; ctx.fillRect(x + 0.28, y + 0.12, 0.44, 0.8);
      ctx.fillStyle = '#6f6c67'; for (let k = 0; k < 3; k++) ctx.fillRect(x + 0.24 + k * 0.19, y + 0.02, 0.13, 0.14);
      ctx.fillStyle = roof; ctx.fillRect(x + 0.4, y + 0.36, 0.2, 0.12);
      return true;
    }
    case 'pasar': {
      ctx.fillStyle = '#b8875a'; ctx.fillRect(x + 0.1, y + 0.5, 0.8, 0.38);
      for (let k = 0; k < 4; k++) { ctx.fillStyle = k % 2 ? '#f3efe6' : roof; ctx.fillRect(x + 0.06 + k * 0.22, y + 0.22, 0.22, 0.26); }
      ctx.fillStyle = '#e0505a'; ctx.beginPath(); ctx.arc(x + 0.35, y + 0.68, 0.07, 0, 7); ctx.fill();
      ctx.fillStyle = '#e8c64a'; ctx.beginPath(); ctx.arc(x + 0.6, y + 0.7, 0.07, 0, 7); ctx.fill();
      return true;
    }
  }
  return false;
}

const h = (a: number, b: number, c: number) => {
  let n = (a * 73856093) ^ (b * 19349663) ^ (c * 83492791);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
};
function person(ctx: CanvasRenderingContext2D, x: number, y: number, hue: number, step: number, tool: 'spear' | 'pack' | null) {
  const bob = Math.sin(step) * 0.03;
  ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.ellipse(x, y + 0.17, 0.11, 0.04, 0, 0, 7); ctx.fill();
  ctx.fillStyle = `hsl(${hue} 55% 42%)`; rr(ctx, x - 0.08, y - 0.08 + bob, 0.16, 0.22, 0.06); ctx.fill();
  ctx.fillStyle = '#f0c9a0'; ctx.beginPath(); ctx.arc(x, y - 0.15 + bob, 0.075, 0, 7); ctx.fill();
  if (tool === 'spear') { ctx.strokeStyle = '#5a4632'; ctx.lineWidth = 0.035; ctx.beginPath(); ctx.moveTo(x + 0.12, y + 0.15); ctx.lineTo(x + 0.16, y - 0.35); ctx.stroke(); ctx.fillStyle = '#b8c0c8'; ctx.beginPath(); ctx.moveTo(x + 0.16, y - 0.43); ctx.lineTo(x + 0.2, y - 0.33); ctx.lineTo(x + 0.12, y - 0.34); ctx.fill(); }
  if (tool === 'pack') { ctx.fillStyle = '#9b7653'; rr(ctx, x - 0.17, y - 0.08 + bob, 0.1, 0.14, 0.03); ctx.fill(); }
}

/** People walking around their village (purely visual, derived from time so it costs nothing to save). */
export function drawFolk(ctx: CanvasRenderingContext2D, s: State, vh: Map<number, number>, x0: number, y0: number, x1: number, y1: number, far: boolean) {
  if (far) return;
  for (const v of s.civ.villages) {
    if (v.x < x0 - 8 || v.x > x1 + 8 || v.y < y0 - 8 || v.y > y1 + 8) continue;
    const n = Math.min(8, Math.ceil(v.pop / 5));
    const hue = vh.get(v.id) ?? 0;
    const rad = Math.min(5, 2 + Math.sqrt(v.pop) * 0.4);
    for (let k = 0; k < n; k++) {
      const per = 700 + k * 37;
      const tt = s.tick + k * 977;
      const seg = Math.floor(tt / per), f = (tt % per) / per;
      const pa = (sg: number) => {
        const a = h(v.id, k, sg) * Math.PI * 2, d = 0.6 + h(k, v.id, sg) * rad;
        return { x: v.x + Math.cos(a) * d, y: v.y + Math.sin(a) * d };
      };
      const A = pa(seg), B = pa(seg + 1);
      const mv = Math.min(1, f * 1.6);
      const e = mv * mv * (3 - 2 * mv);
      const x = A.x + (B.x - A.x) * e, y = A.y + (B.y - A.y) * e;
      person(ctx, x, y, hue, tt * 0.25 * (mv < 1 ? 1 : 0), k < v.soldiers / 4 ? 'spear' : null);
    }
    // sickness shows as green motes over the village
    if (v.sick > 0.5) {
      ctx.fillStyle = 'rgba(120,200,80,0.6)';
      for (let k = 0; k < Math.min(6, v.sick); k++) {
        const a = (s.tick * 0.01 + k * 1.3), d = 0.8 + (k % 3) * 0.5;
        ctx.beginPath(); ctx.arc(v.x + Math.cos(a) * d, v.y - 0.8 + Math.sin(a * 1.3) * 0.4, 0.09, 0, 7); ctx.fill();
      }
    }
  }
}

export function drawUnits(ctx: CanvasRenderingContext2D, s: State, x0: number, y0: number, x1: number, y1: number, far: boolean) {
  const hue = new Map(s.civ.tribes.map((t) => [t.id, t.hue] as const));
  for (const u of s.civ.units) {
    if (u.x < x0 - 2 || u.x > x1 + 2 || u.y < y0 - 2 || u.y > y1 + 2) continue;
    const hh = hue.get(u.tribe) ?? 0;
    if (far) { ctx.fillStyle = u.kind === 'tentara' ? `hsl(${hh} 80% 35%)` : `hsl(${hh} 60% 60%)`; ctx.beginPath(); ctx.arc(u.x, u.y, u.kind === 'tentara' ? 0.9 : 0.6, 0, 7); ctx.fill(); continue; }
    const step = s.tick * 0.3;
    if (u.kind === 'tentara') {
      const n = Math.min(6, Math.max(2, Math.round(u.str / 3)));
      for (let k = 0; k < n; k++) person(ctx, u.x + ((k % 3) - 1) * 0.28, u.y + Math.floor(k / 3) * 0.3 - 0.15, hh, step + k, 'spear');
      ctx.strokeStyle = '#3b2a1b'; ctx.lineWidth = 0.05; ctx.beginPath(); ctx.moveTo(u.x - 0.45, u.y + 0.2); ctx.lineTo(u.x - 0.45, u.y - 0.8); ctx.stroke();
      ctx.fillStyle = `hsl(${hh} 75% 45%)`; ctx.beginPath(); ctx.moveTo(u.x - 0.45, u.y - 0.8); ctx.lineTo(u.x + 0.05, u.y - 0.66); ctx.lineTo(u.x - 0.45, u.y - 0.52); ctx.closePath(); ctx.fill();
    } else if (u.kind === 'perantau') {
      for (let k = 0; k < 3; k++) person(ctx, u.x + (k - 1) * 0.25, u.y + (k % 2) * 0.12, hh, step + k, 'pack');
    } else {
      ctx.fillStyle = '#8b6b4d'; rr(ctx, u.x - 0.3, u.y - 0.18, 0.4, 0.26, 0.05); ctx.fill();
      ctx.fillStyle = `hsl(${hh} 60% 55%)`; rr(ctx, u.x - 0.28, u.y - 0.3, 0.36, 0.14, 0.05); ctx.fill();
      ctx.fillStyle = '#3b2a1b'; ctx.beginPath(); ctx.arc(u.x - 0.2, u.y + 0.1, 0.07, 0, 7); ctx.arc(u.x + 0.02, u.y + 0.1, 0.07, 0, 7); ctx.fill();
      person(ctx, u.x + 0.3, u.y, hh, step, null);
    }
  }
}

export function drawFire(ctx: CanvasRenderingContext2D, s: State, x0: number, y0: number, x1: number, y1: number, t: number) {
  for (const f of s.nature.fire) {
    const x = f.i % W, y = (f.i / W) | 0;
    if (x < x0 || x > x1 || y < y0 || y > y1) continue;
    const fl = Math.sin(t / 90 + f.i) * 0.08;
    ctx.fillStyle = 'rgba(255,120,40,0.35)'; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, 0.55, 0, 7); ctx.fill();
    ctx.fillStyle = '#ff7a2a'; ctx.beginPath(); ctx.moveTo(x + 0.2, y + 0.85); ctx.quadraticCurveTo(x + 0.15, y + 0.4 + fl, x + 0.5, y + 0.05 + fl); ctx.quadraticCurveTo(x + 0.85, y + 0.4 - fl, x + 0.8, y + 0.85); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd34d'; ctx.beginPath(); ctx.moveTo(x + 0.35, y + 0.85); ctx.quadraticCurveTo(x + 0.32, y + 0.55, x + 0.5, y + 0.35 - fl); ctx.quadraticCurveTo(x + 0.68, y + 0.55, x + 0.65, y + 0.85); ctx.closePath(); ctx.fill();
  }
}

export function drawWeather(ctx: CanvasRenderingContext2D, s: State, t: number, far: boolean, ts = 20) {
  const thin = far ? 0.55 : Math.max(0.12, Math.min(0.4, 6 / ts));
  const season = seasonOf(s);
  for (const c of s.nature.clouds) {
    // shadow, then the cloud, then rain
    ctx.fillStyle = `rgba(20,30,50,${0.12 * thin})`;
    ctx.beginPath(); ctx.ellipse(c.x + 1, c.y + 1.5, c.r * 1.05, c.r * 0.7, 0, 0, 7); ctx.fill();
    if (c.rain && !far) {
      ctx.strokeStyle = season === 3 ? 'rgba(255,255,255,0.8)' : 'rgba(150,190,230,0.55)'; ctx.lineWidth = 0.04;
      ctx.beginPath();
      for (let k = 0; k < c.r * 10; k++) {
        const a = h(c.id, k, 1) * Math.PI * 2, d = Math.sqrt(h(k, c.id, 2)) * c.r * 0.9;
        const fall = ((t / 6 + k * 37) % 100) / 100;
        const rx = c.x + Math.cos(a) * d, ry = c.y + Math.sin(a) * d * 0.7 + fall * 1.2;
        if (season === 3) { ctx.moveTo(rx + 0.05, ry); ctx.arc(rx, ry, 0.05, 0, 7); } else { ctx.moveTo(rx, ry); ctx.lineTo(rx - 0.08, ry + 0.35); }
      }
      ctx.stroke();
    }
    const col = c.storm ? '90,96,112' : c.rain ? '200,208,220' : '250,250,252';
    ctx.fillStyle = `rgba(${col},${thin})`;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2, d = c.r * 0.45;
      ctx.beginPath(); ctx.arc(c.x + Math.cos(a) * d, c.y - 1 + Math.sin(a) * d * 0.5, c.r * (0.45 + h(c.id, k, 3) * 0.2), 0, 7); ctx.fill();
    }
  }
}

export function drawFx(ctx: CanvasRenderingContext2D, s: State, t: number) {
  for (const f of s.nature.fx) {
    const age = s.tick - f.t, p = age / f.dur;
    switch (f.k) {
      case 'petir': {
        if (p > 0.6) break;
        ctx.strokeStyle = `rgba(255,250,200,${1 - p})`; ctx.lineWidth = 0.14;
        ctx.beginPath(); let x = f.x, y = f.y - 12; ctx.moveTo(x, y);
        for (let k = 0; k < 8; k++) { x += (h(f.t, k, 5) - 0.5) * 1.4; y += 1.5; ctx.lineTo(x, y); }
        ctx.lineTo(f.x, f.y); ctx.stroke();
        ctx.fillStyle = `rgba(255,255,220,${0.5 * (1 - p)})`; ctx.beginPath(); ctx.arc(f.x, f.y, 1.4, 0, 7); ctx.fill();
        break;
      }
      case 'meteor': {
        if (p < 0.25) { const q = p / 0.25; const mx = f.x - 10 * (1 - q), my = f.y - 14 * (1 - q); ctx.fillStyle = '#ffb347'; ctx.beginPath(); ctx.arc(mx, my, 0.7, 0, 7); ctx.fill(); ctx.strokeStyle = 'rgba(255,160,60,0.6)'; ctx.lineWidth = 0.5; ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx - 3, my - 4.2); ctx.stroke(); }
        else { const q = (p - 0.25) / 0.75; ctx.fillStyle = `rgba(255,180,80,${0.7 * (1 - q)})`; ctx.beginPath(); ctx.arc(f.x, f.y, 1 + q * 5, 0, 7); ctx.fill(); }
        break;
      }
      case 'gempa': case 'banjir': {
        ctx.strokeStyle = f.k === 'gempa' ? `rgba(120,80,40,${0.6 * (1 - p)})` : `rgba(60,140,220,${0.6 * (1 - p)})`; ctx.lineWidth = 0.2;
        for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(f.x, f.y, ((p * 3 + k / 3) % 1) * f.r * 1.5, 0, 7); ctx.stroke(); }
        break;
      }
      case 'berkah': case 'kutuk': case 'wabah': case 'lahir': {
        const col = f.k === 'berkah' ? '255,220,90' : f.k === 'kutuk' ? '150,70,200' : f.k === 'wabah' ? '110,200,70' : '255,255,255';
        ctx.fillStyle = `rgba(${col},${0.25 * (1 - p)})`; ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.5 + p), 0, 7); ctx.fill();
        ctx.fillStyle = `rgba(${col},${0.9 * (1 - p)})`;
        for (let k = 0; k < 14; k++) { const a = h(f.t, k, 7) * Math.PI * 2, d = h(k, f.t, 8) * f.r; ctx.beginPath(); ctx.arc(f.x + Math.cos(a) * d, f.y + Math.sin(a) * d - p * 2, 0.1, 0, 7); ctx.fill(); }
        break;
      }
    }
  }
  void t;
}

/** Shake offset for earthquakes (in tiles). */
export function shake(s: State): { x: number; y: number } {
  for (const f of s.nature.fx) if (f.k === 'gempa' && s.tick - f.t < 60) { const a = s.tick * 1.7; return { x: Math.sin(a) * 0.12, y: Math.cos(a * 1.3) * 0.08 }; }
  return { x: 0, y: 0 };
}

export function drawSeason(ctx: CanvasRenderingContext2D, s: State, vw: number, vh: number, t: number) {
  const season = seasonOf(s);
  if (season === 3) {
    ctx.fillStyle = 'rgba(235,242,250,0.16)'; ctx.fillRect(0, 0, vw, vh);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (let k = 0; k < 40; k++) {
      const x = (h(k, 1, 9) * vw + t * 0.02 * (1 + h(k, 2, 9))) % vw, y = (h(k, 3, 9) * vh + t * 0.05 * (1 + h(k, 4, 9))) % vh;
      ctx.beginPath(); ctx.arc(x, y, 1.5 + h(k, 5, 9) * 1.5, 0, 7); ctx.fill();
    }
  } else if (season === 2) { ctx.fillStyle = 'rgba(230,140,50,0.07)'; ctx.fillRect(0, 0, vw, vh); }
  else if (season === 1) { ctx.fillStyle = s.nature.drought > 0 ? 'rgba(240,190,80,0.13)' : 'rgba(255,220,120,0.05)'; ctx.fillRect(0, 0, vw, vh); }
}

/** Names of villages (near) or kingdoms (far), drawn in screen space. */
export function drawCivLabels(ctx: CanvasRenderingContext2D, s: State, sx: (x: number) => number, sy: (y: number) => number, ts: number, vw: number, vh: number) {
  const far = ts < 11;
  const tribes = new Map(s.civ.tribes.map((t) => [t.id, t] as const));
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const label = (txt: string, X: number, Y: number, size: number, hue: number, bold = true) => {
    ctx.font = `${bold ? 700 : 600} ${size}px system-ui, sans-serif`;
    const w = ctx.measureText(txt).width + size;
    ctx.fillStyle = `hsla(${hue} 60% 30% / 0.85)`; rr(ctx, X - w / 2, Y - size * 0.75, w, size * 1.5, size * 0.5); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(txt, X, Y + 0.5);
  };
  if (far) {
    const seen = new Set<number>();
    for (const v of [...s.civ.villages].sort((a, b) => Number(b.capital) - Number(a.capital) || b.pop - a.pop)) {
      const t = tribes.get(v.tribe);
      if (!t || seen.has(t.id)) continue;
      seen.add(t.id);
      const X = sx(v.x), Y = sy(v.y) - 14;
      if (X < -60 || X > vw + 60 || Y < -20 || Y > vh + 20) continue;
      label(`${t.kingdom ? '👑 ' : ''}${t.name}`, X, Y, 11, t.hue);
    }
    return;
  }
  for (const v of s.civ.villages) {
    const t = tribes.get(v.tribe);
    if (!t) continue;
    const X = sx(v.x), Y = sy(v.y - 1.25);
    if (X < -80 || X > vw + 80 || Y < -20 || Y > vh + 20) continue;
    const icon = v.capital && t.kingdom ? '👑 ' : v.level === 'kota' ? '🏰 ' : '';
    label(`${icon}${v.name} · ${Math.round(v.pop)}`, X, Y, Math.max(10, Math.min(13, ts * 0.38)), t.hue);
  }
  void (null as unknown as Village);
}
