import { H, W, idx, type ObjType } from './sim/world';
import { deviceEffects } from './sim/items';
import { drawFog, drawTerrain } from './terrain';
import { drawCivLabels, drawCivStruct, drawFire, drawFolk, drawFx, drawSeason, drawTerritory, drawUnits, drawWeather, hueMap, shake } from './render2';
import type { Animal } from './sim/fauna';
import { devices, hour, rootOf, type Agent, type State } from './sim/sim';

const OBJ_DOT: Record<ObjType, string> = { tree: '#2f5a26', rock: '#6f6a64', reed: '#9fb85a', bush: '#c0404c', clay: '#b9714a', crystal: '#b070e0' };

export interface Camera { x: number; y: number; z: number }
export const TILE = 28;

const ICON: Record<string, string> = {
  makan: '🍓', tidur: '💤', jelajah: '🧭', 'kumpul pohon': '🪓', 'kumpul batu': '⛏️', 'kumpul serat': '🌾', 'kumpul buah': '🍓',
  'kumpul liat': '🟤', 'kumpul kristal': '💎', eksperimen: '⚗️', buat: '🔨', bangun: '🧱', simpan: '📦', tanam: '🌱', baca: '📜', pasang: '✨', buru: '🏹', jinakkan: '🤝', ternak: '🐑', pulang: '↩️', bicara: '💬', bantu: '🎁', curi: '🫳', serang: '👊', bajak: '🧬', rekrut: '🪝',
};

function matColor(s: State, mat: string): string {
  if (mat === 'kayu') return '#8b6b4d';
  const d = s.items[mat];
  return d ? `hsl(${d.hue} 32% 42%)` : '#8b6b4d';
}

export function draw(ctx: CanvasRenderingContext2D, s: State, cam: Camera, vw: number, vh: number, selected: number | null, t: number) {
  const ts = TILE * cam.z;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#2c3340';
  ctx.fillRect(0, 0, vw, vh);
  const sh = shake(s);
  ctx.setTransform(ts, 0, 0, ts, vw / 2 - (cam.x + sh.x) * ts, vh / 2 - (cam.y + sh.y) * ts);
  const x0 = Math.max(0, Math.floor(cam.x - vw / 2 / ts) - 1), x1 = Math.min(W, Math.ceil(cam.x + vw / 2 / ts) + 1);
  const y0 = Math.max(0, Math.floor(cam.y - vh / 2 / ts) - 1), y1 = Math.min(H, Math.ceil(cam.y + vh / 2 / ts) + 1);
  const w = s.world;
  drawTerrain(ctx, w, x0, y0, x1, y1);
  const far = ts < 11; // zoomed far out: draw simple shapes only
  const vhm = hueMap(s);
  const tierOf = new Map<number, number>();
  for (const v of s.civ.villages) tierOf.set(v.id, s.civ.tribes.find((q) => q.id === v.tribe)?.tier ?? 0);
  drawTerritory(ctx, s, vhm, x0, y0, x1, y1);
  // structures
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const st = w.st[idx(x, y)];
    if (!st) continue;
    if (st.own !== undefined) { drawCivStruct(ctx, st, x, y, vhm.get(st.own) ?? 0, far, tierOf.get(st.own) ?? 0); continue; }
    if (st.t === 'farm') {
      ctx.fillStyle = '#c4a581'; rr(ctx, x + 0.06, y + 0.06, 0.88, 0.88, 0.12); ctx.fill();
      ctx.strokeStyle = 'rgba(120,86,50,0.35)'; ctx.lineWidth = 0.04;
      for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(x + 0.15, y + k * 0.25); ctx.lineTo(x + 0.85, y + k * 0.25); ctx.stroke(); }
      if (st.crop >= 0) {
        ctx.fillStyle = '#6aa85a'; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, 0.08 + st.crop * 0.27, 0, 7); ctx.fill();
        if (st.crop >= 1) { ctx.fillStyle = '#e0505a'; for (const [a, b] of [[0.38, 0.42], [0.6, 0.48], [0.47, 0.64]]) { ctx.beginPath(); ctx.arc(x + a, y + b, 0.07, 0, 7); ctx.fill(); } }
      }
      continue;
    }
    if (st.t === 'fence') {
      ctx.strokeStyle = '#9b7653'; ctx.lineWidth = 0.09;
      const n = (dx: number, dy: number) => { const q = w.st[idx(x + dx, y + dy)]; return !!q && q.t === 'fence'; };
      ctx.beginPath();
      if (n(1, 0)) { ctx.moveTo(x + 0.5, y + 0.4); ctx.lineTo(x + 1, y + 0.4); ctx.moveTo(x + 0.5, y + 0.62); ctx.lineTo(x + 1, y + 0.62); }
      if (n(-1, 0)) { ctx.moveTo(x, y + 0.4); ctx.lineTo(x + 0.5, y + 0.4); ctx.moveTo(x, y + 0.62); ctx.lineTo(x + 0.5, y + 0.62); }
      if (n(0, 1)) { ctx.moveTo(x + 0.5, y + 0.5); ctx.lineTo(x + 0.5, y + 1); }
      if (n(0, -1)) { ctx.moveTo(x + 0.5, y); ctx.lineTo(x + 0.5, y + 0.5); }
      ctx.stroke();
      ctx.fillStyle = '#7a5a3e'; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, 0.09, 0, 7); ctx.fill();
      continue;
    }
    if (st.t === 'device') {
      const d = s.items[st.mat];
      const hue = d ? d.hue : 200;
      const pulse = 0.5 + Math.sin(t / 500 + x) * 0.2;
      ctx.fillStyle = `hsla(${hue} 80% 60% / ${0.25 * pulse})`; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, 0.55, 0, 7); ctx.fill();
      ctx.fillStyle = '#3b4252'; rr(ctx, x + 0.2, y + 0.55, 0.6, 0.3, 0.08); ctx.fill();
      ctx.fillStyle = `hsl(${hue} 70% 58%)`;
      ctx.beginPath(); ctx.moveTo(x + 0.5, y + 0.1); ctx.lineTo(x + 0.78, y + 0.6); ctx.lineTo(x + 0.22, y + 0.6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.arc(x + 0.5, y + 0.42, 0.08, 0, 7); ctx.fill();
      continue;
    }
    ctx.fillStyle = '#f1e6d3';
    ctx.fillRect(x, y, 1.01, 1.01);
    if (st.t === 'wall') {
      ctx.fillStyle = matColor(s, st.mat); rr(ctx, x + 0.04, y + 0.04, 0.92, 0.92, 0.14); ctx.fill();
    } else if (st.t === 'door') {
      ctx.fillStyle = '#c99b6b'; rr(ctx, x + 0.12, y + 0.36, 0.76, 0.28, 0.08); ctx.fill();
    } else if (st.t === 'bed') {
      ctx.fillStyle = '#ffffff'; rr(ctx, x + 0.14, y + 0.08, 0.72, 0.84, 0.12); ctx.fill();
      ctx.fillStyle = '#9fb7e8'; rr(ctx, x + 0.14, y + 0.42, 0.72, 0.5, 0.1); ctx.fill();
      ctx.fillStyle = '#e8eef9'; rr(ctx, x + 0.24, y + 0.14, 0.52, 0.2, 0.08); ctx.fill();
    } else if (st.t === 'chest') {
      ctx.fillStyle = '#a8774a'; rr(ctx, x + 0.14, y + 0.22, 0.72, 0.56, 0.1); ctx.fill();
      ctx.fillStyle = '#e8c36a'; ctx.fillRect(x + 0.45, y + 0.42, 0.1, 0.14);
    } else if (st.t === 'bench') {
      ctx.fillStyle = '#8893a3'; rr(ctx, x + 0.1, y + 0.2, 0.8, 0.6, 0.1); ctx.fill();
      ctx.fillStyle = '#c86fd0'; ctx.beginPath(); ctx.arc(x + 0.35, y + 0.45, 0.09, 0, 7); ctx.fill();
      ctx.fillStyle = '#f4c34f'; ctx.fillRect(x + 0.55, y + 0.38, 0.18, 0.14);
    }
  }
  // objects
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const o = w.obj[idx(x, y)];
    if (!o) continue;
    if (far) { ctx.fillStyle = OBJ_DOT[o.t]; ctx.fillRect(x + 0.2, y + 0.2, 0.6, 0.6); } else drawObj(ctx, o.t, o.amt, x + 0.5, y + 0.5, t);
  }
  drawFire(ctx, s, x0, y0, x1, y1, t);
  // animals
  for (const an of s.fauna.animals) {
    if (an.x < x0 - 1 || an.x > x1 + 1 || an.y < y0 - 1 || an.y > y1 + 1) continue;
    if (far) { ctx.fillStyle = an.g.temper > 0.6 ? '#d0453a' : `hsl(${an.g.hue} 45% 45%)`; ctx.beginPath(); ctx.arc(an.x, an.y, 0.45, 0, 7); ctx.fill(); continue; }
    drawAnimal(ctx, an, t);
  }
  drawFog(ctx, x0, y0, x1, y1);
  drawFolk(ctx, s, vhm, x0, y0, x1, y1, far);
  drawUnits(ctx, s, x0, y0, x1, y1, far);
  // threads between each clone and the Inti it belongs to
  for (const a of s.agents) {
    if (!a.clone) continue;
    const root = rootOf(s, a);
    ctx.strokeStyle = `hsla(${root.hue} 70% 55% / ${0.2 + a.loyal * 0.4})`; ctx.lineWidth = 0.05; ctx.setLineDash([0.15, 0.15]);
    ctx.beginPath(); ctx.moveTo(root.x, root.y); ctx.lineTo(a.x, a.y); ctx.stroke(); ctx.setLineDash([]);
  }
  for (const a of s.agents) drawAgent(ctx, a, a.id === selected, t);
  drawFx(ctx, s, t);
  drawWeather(ctx, s, t, far, ts);
  // night tint
  const h = hour(s);
  const dark = h < 5 ? 1 : h < 7 ? 1 - (h - 5) / 2 : h < 19 ? 0 : h < 21 ? (h - 19) / 2 : 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (dark > 0) {
    ctx.fillStyle = `rgba(22,30,72,${0.38 * dark})`;
    ctx.fillRect(0, 0, vw, vh);
    // inventions that give light glow through the night
    ctx.globalCompositeOperation = 'lighter';
    for (const { i, d } of devices(s)) {
      const L = deviceEffects(d).light;
      if (!L) continue;
      const X = vw / 2 + ((i % W) + 0.5 - cam.x) * ts, Y = vh / 2 + (((i / W) | 0) + 0.5 - cam.y) * ts;
      const g = ctx.createRadialGradient(X, Y, 0, X, Y, L * ts);
      g.addColorStop(0, `rgba(255,214,140,${0.35 * dark})`); g.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = g; ctx.fillRect(X - L * ts, Y - L * ts, L * ts * 2, L * ts * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  drawSeason(ctx, s, vw, vh, t);
  // labels in screen space (crisp text)
  const sx = (x: number) => vw / 2 + (x - cam.x) * ts, sy = (y: number) => vh / 2 + (y - cam.y) * ts;
  drawCivLabels(ctx, s, sx, sy, ts, vw, vh);
  for (const a of s.agents) {
    const r = (a.clone ? 0.27 : 0.38) * ts;
    const X = sx(a.x), Y = sy(a.y);
    const act = a.merging ? 'pulang' : a.task?.act;
    const icon = act ? ICON[act] : '';
    const fs = Math.max(11, Math.min(18, ts * 0.42));
    if (icon) {
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      rr(ctx, X + r * 0.4, Y - r - fs * 1.35, fs * 1.45, fs * 1.3, fs * 0.45); ctx.fill();
      ctx.font = `${fs}px system-ui, "Noto Color Emoji", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#000'; ctx.fillText(icon, X + r * 0.4 + fs * 0.72, Y - r - fs * 0.62);
    }
    if (a.id === selected || cam.z > 1.3 || !a.clone) {
      ctx.font = `${a.clone ? 600 : 800} ${Math.max(10, fs * (a.clone ? 0.8 : 0.9))}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.strokeText(a.name, X, Y + r + 3);
      ctx.fillStyle = a.clone ? '#1f2937' : `hsl(${a.hue} 60% 30%)`; ctx.fillText(a.name, X, Y + r + 3);
    }
  }
  // speech: their own words, and (for the selected one) what they meant
  for (const a of s.agents) {
    if (!a.say || a.say.until < s.tick) continue;
    const X = sx(a.x), Y = sy(a.y) - (a.clone ? 0.27 : 0.38) * ts - Math.max(11, Math.min(18, ts * 0.42)) * 1.6;
    if (X < -100 || X > vw + 100 || Y < -60 || Y > vh + 60) continue;
    const fs = Math.max(11, Math.min(15, ts * 0.36));
    const life = Math.min(1, (a.say.until - s.tick) / 30);
    const showGloss = a.id === selected || cam.z > 2.2;
    ctx.font = `italic 600 ${fs}px system-ui, sans-serif`;
    const w1 = ctx.measureText(a.say.text).width;
    ctx.font = `${fs * 0.78}px system-ui, sans-serif`;
    const g = `“${a.say.gloss}”`;
    const w2 = showGloss ? ctx.measureText(g).width : 0;
    const bw = Math.max(w1, w2) + 16, bh = fs * (showGloss ? 2.25 : 1.4) + 6;
    const bad = a.say.tone === 'ancam' || a.say.tone === 'hina' || a.say.tone === 'tersinggung' || a.say.tone === 'melawan';
    ctx.globalAlpha = life;
    ctx.fillStyle = bad ? 'rgba(255,236,234,0.97)' : 'rgba(255,255,255,0.96)';
    ctx.strokeStyle = `hsl(${rootOf(s, a).hue} 60% 50%)`; ctx.lineWidth = 1.5;
    rr(ctx, X - bw / 2, Y - bh, bw, bh, 9); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X - 5, Y - 0.5); ctx.lineTo(X, Y + 6); ctx.lineTo(X + 5, Y - 0.5); ctx.closePath(); ctx.fill();
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.font = `italic 600 ${fs}px system-ui, sans-serif`; ctx.fillStyle = bad ? '#9b1c1c' : '#1f2937';
    ctx.fillText(a.say.text, X, Y - bh + 4);
    if (showGloss) { ctx.font = `${fs * 0.78}px system-ui, sans-serif`; ctx.fillStyle = '#667085'; ctx.fillText(g, X, Y - bh + 4 + fs * 1.25); }
    ctx.globalAlpha = 1;
  }
}

function drawAgent(ctx: CanvasRenderingContext2D, a: Agent, sel: boolean, t: number) {
  const r = a.clone ? 0.27 : 0.38;
  const pulse = 1 + Math.sin(t / 300 + a.id) * 0.05;
  const g = ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, r * 2.4);
  g.addColorStop(0, `hsla(${a.hue} 85% 60% / 0.45)`); g.addColorStop(1, `hsla(${a.hue} 85% 60% / 0)`);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(a.x, a.y, r * 2.4 * pulse, 0, 7); ctx.fill();
  if (a.fx > 0) {
    ctx.strokeStyle = `hsla(${a.hue} 80% 55% / ${a.fx})`; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.arc(a.x, a.y, r + (1 - a.fx) * 1.6, 0, 7); ctx.stroke();
  }
  ctx.fillStyle = `hsl(${a.hue} 72% 52%)`;
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.07;
  ctx.beginPath(); ctx.arc(a.x, a.y, r, 0, 7); ctx.fill(); ctx.stroke();
  if (!a.clone) { ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.beginPath(); ctx.arc(a.x, a.y, r * 0.38, 0, 7); ctx.fill(); }
  if (sel) { ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 0.05; ctx.setLineDash([0.1, 0.08]); ctx.beginPath(); ctx.arc(a.x, a.y, r + 0.18, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
}

function drawAnimal(ctx: CanvasRenderingContext2D, an: Animal, t: number) {
  const g = an.g;
  const r = 0.16 + g.size * 0.15;
  const dir = Math.atan2(an.ty - an.y, an.tx - an.x);
  const moving = Math.hypot(an.tx - an.x, an.ty - an.y) > 0.1 && an.mood !== 'terjerat';
  const step = moving ? Math.sin(t / 90 + an.id) * 0.06 : 0;
  ctx.save();
  ctx.translate(an.x, an.y);
  ctx.fillStyle = 'rgba(30,40,30,0.18)'; ctx.beginPath(); ctx.ellipse(0.04, r * 0.75, r * 1.1, r * 0.35, 0, 0, 7); ctx.fill();
  ctx.rotate(Math.abs(dir) > Math.PI / 2 ? Math.PI : 0);
  const flip = 1;
  // legs
  ctx.strokeStyle = `hsl(${g.hue} 30% 28%)`; ctx.lineWidth = 0.05;
  const pairs = g.legs / 2;
  for (let k = 0; k < pairs; k++) {
    const lx = -r * 0.6 + (k / Math.max(1, pairs - 1 || 1)) * r * 1.2 * (pairs > 1 ? 1 : 0);
    ctx.beginPath(); ctx.moveTo(lx, 0); ctx.lineTo(lx + step * (k % 2 ? 1 : -1), r * 0.85); ctx.stroke();
  }
  // body
  ctx.fillStyle = `hsl(${g.hue} 45% ${g.temper > 0.55 ? 40 : 58}%)`;
  ctx.beginPath(); ctx.ellipse(0, 0, r * 1.15, r * 0.75, 0, 0, 7); ctx.fill();
  if (g.pattern === 1) { ctx.fillStyle = `hsla(${g.hue} 40% 25% / 0.45)`; for (const [a, b] of [[-0.4, -0.2], [0.2, 0.15], [-0.05, 0.25]]) { ctx.beginPath(); ctx.arc(a * r, b * r, r * 0.16, 0, 7); ctx.fill(); } }
  if (g.pattern === 2) { ctx.strokeStyle = `hsla(${g.hue} 40% 25% / 0.45)`; ctx.lineWidth = r * 0.14; for (const a of [-0.45, 0, 0.45]) { ctx.beginPath(); ctx.moveTo(a * r, -r * 0.6); ctx.lineTo(a * r, r * 0.6); ctx.stroke(); } }
  // head
  ctx.fillStyle = `hsl(${g.hue} 45% ${g.temper > 0.55 ? 34 : 50}%)`;
  ctx.beginPath(); ctx.arc(flip * r * 1.15, -r * 0.35, r * 0.48, 0, 7); ctx.fill();
  ctx.fillStyle = g.temper > 0.55 ? '#ff4d4d' : '#1d2430';
  ctx.beginPath(); ctx.arc(flip * r * 1.3, -r * 0.45, Math.max(0.025, r * 0.09), 0, 7); ctx.fill();
  if (an.tame) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.05; ctx.beginPath(); ctx.arc(flip * r * 0.85, -r * 0.2, r * 0.32, 0, 7); ctx.stroke(); }
  ctx.restore();
  if (an.mood === 'terjerat') {
    ctx.strokeStyle = '#d92d20'; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.moveTo(an.x - 0.25, an.y - 0.25); ctx.lineTo(an.x + 0.25, an.y + 0.25); ctx.moveTo(an.x + 0.25, an.y - 0.25); ctx.lineTo(an.x - 0.25, an.y + 0.25); ctx.stroke();
  }
}

function drawObj(ctx: CanvasRenderingContext2D, t: ObjType, amt: number, x: number, y: number, time: number) {
  switch (t) {
    case 'tree': {
      const r = 0.3 + amt * 0.03;
      ctx.fillStyle = 'rgba(40,60,30,0.15)'; ctx.beginPath(); ctx.ellipse(x + 0.06, y + 0.1, r, r * 0.8, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#5f9a55'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      ctx.fillStyle = '#7db86c'; ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.5, 0, 7); ctx.fill();
      break;
    }
    case 'rock': {
      ctx.fillStyle = '#9aa3ad'; rr(ctx, x - 0.32, y - 0.24, 0.64, 0.5, 0.18); ctx.fill();
      ctx.fillStyle = '#b9c1ca'; rr(ctx, x - 0.22, y - 0.2, 0.28, 0.2, 0.08); ctx.fill();
      break;
    }
    case 'bush': {
      ctx.fillStyle = '#6fae63'; ctx.beginPath(); ctx.arc(x, y, 0.3, 0, 7); ctx.fill();
      ctx.fillStyle = '#e0505a';
      const pts = [[-0.12, -0.08], [0.1, -0.1], [0, 0.1], [0.14, 0.08]];
      for (let k = 0; k < Math.min(amt, pts.length); k++) { ctx.beginPath(); ctx.arc(x + pts[k][0], y + pts[k][1], 0.07, 0, 7); ctx.fill(); }
      break;
    }
    case 'reed': {
      ctx.strokeStyle = '#7f9e4a'; ctx.lineWidth = 0.05;
      for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(x + k * 0.12, y + 0.3); ctx.quadraticCurveTo(x + k * 0.16, y, x + k * 0.2 + Math.sin(time / 700 + k) * 0.03, y - 0.28); ctx.stroke(); }
      break;
    }
    case 'clay': {
      ctx.fillStyle = '#c47f55'; ctx.beginPath(); ctx.ellipse(x, y + 0.05, 0.32, 0.2, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#d99a72'; ctx.beginPath(); ctx.ellipse(x - 0.08, y, 0.12, 0.07, 0, 0, 7); ctx.fill();
      break;
    }
    case 'crystal': {
      const gl = 0.5 + Math.sin(time / 400) * 0.2;
      ctx.fillStyle = `rgba(170,110,240,${0.25 * gl})`; ctx.beginPath(); ctx.arc(x, y, 0.45, 0, 7); ctx.fill();
      ctx.fillStyle = '#9b6be8';
      ctx.beginPath(); ctx.moveTo(x, y - 0.34); ctx.lineTo(x + 0.2, y); ctx.lineTo(x, y + 0.3); ctx.lineTo(x - 0.2, y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#d2b8ff'; ctx.beginPath(); ctx.moveTo(x, y - 0.3); ctx.lineTo(x + 0.08, y - 0.02); ctx.lineTo(x - 0.06, y - 0.02); ctx.closePath(); ctx.fill();
      break;
    }
  }
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
