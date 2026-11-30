import { G, H, W, idx, inb, isWater, type World } from './sim/world';

/**
 * Ground is pixel art (8×8 per tile) so every soil type is easy to tell apart at a glance.
 * Everything else in the game stays clean vector. Tiles are painted once into an offscreen
 * canvas and repainted only when the ground under them changes.
 */
export const PX = 8;
const PAL: string[][] = [
  ['#7fb85a', '#73ad4f', '#8bc364', '#79b356'], // rumput
  ['#ead9a3', '#e0cc90', '#f2e3b6', '#e6d39b'], // pantai
  ['#5aa7d8', '#529dcf', '#66b2e0', '#5aa7d8'], // air
  ['#2f6fa8', '#2b669c', '#3779b3', '#2f6fa8'], // laut
  ['#4f7d3a', '#46722f', '#5a8a44', '#3d6430'], // hutan
  ['#aa9c7e', '#9b8d6f', '#b8ab8e', '#a39577'], // bukit
  ['#7d7b82', '#6c6a71', '#8e8c93', '#5f5d63'], // gunung
  ['#eef3f7', '#e2e9f0', '#f8fbfd', '#e8eef4'], // salju
  ['#e3b968', '#d8ac5a', '#ecc57c', '#deb262'], // gurun
  ['#6f8d5a', '#62804e', '#7a9a63', '#6a8756'], // rawa
  ['#4b403b', '#3e3431', '#5a4d46', '#463b36'], // kawah
  ['#5b5a4c', '#4e4d41', '#67665a', '#57553f'], // abu (bekas terbakar)
];
const ACCENT: (string | null)[] = ['#e6d76a', '#cdb57a', '#bfe6fa', '#4a88bf', '#2f5226', '#7c725e', '#e8edf2', '#c8d5e1', '#c4964a', '#5b8f9c', '#d0683c', '#86a85a'];

const h3 = (a: number, b: number, c: number) => {
  let n = (a * 73856093) ^ (b * 19349663) ^ (c * 83492791);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) % 1000 / 1000;
};

let cv: HTMLCanvasElement | null = null, cx: CanvasRenderingContext2D | null = null;
let fog: HTMLCanvasElement | null = null, fx: CanvasRenderingContext2D | null = null;
let last: Int16Array | null = null, lastSeen: Uint8Array | null = null, lastWorld: World | null = null;

function paint(w: World, x: number, y: number) {
  const g = w.ground[idx(x, y)];
  const pal = PAL[g] ?? PAL[0];
  const c = cx!;
  for (let py = 0; py < PX; py++) for (let px = 0; px < PX; px++) {
    const r = h3(x * PX + px, y * PX + py, g);
    c.fillStyle = pal[r < 0.45 ? 0 : r < 0.7 ? 1 : r < 0.9 ? 2 : 3];
    c.fillRect(x * PX + px, y * PX + py, 1, 1);
  }
  const acc = ACCENT[g];
  const at = (px: number, py: number, col = acc!) => { c.fillStyle = col; c.fillRect(x * PX + px, y * PX + py, 1, 1); };
  const r = h3(x, y, 99);
  switch (g) {
    case G.RUMPUT: if (r < 0.18) { at(2 + (r * 20 | 0) % 4, 3); at(5, 5, '#f2f2f2'); } else for (let k = 0; k < 3; k++) at((h3(x, y, k) * 7) | 0, (h3(y, x, k) * 7) | 0, '#5f9a45'); break;
    case G.PANTAI: if (r < 0.3) { at(1, 6); at(2, 6); } break;
    case G.AIR: case G.LAUT: for (let k = 0; k < 2; k++) { const px = (h3(x, y, k + 5) * 6) | 0, py = (h3(y, x, k + 5) * 7) | 0; at(px, py); at(px + 1, py); } break;
    case G.HUTAN: for (let k = 0; k < 4; k++) at((h3(x, y, k) * 8) | 0, (h3(y, x, k) * 8) | 0); break;
    case G.BUKIT: { const px = 1 + ((r * 5) | 0); at(px, 4); at(px + 1, 4); at(px, 3, '#c9bea6'); break; }
    case G.GUNUNG: at(3, 1, '#f1f4f7'); at(4, 1, '#f1f4f7'); at(2, 2, '#d7dce2'); at(5, 2, '#d7dce2'); at(1, 6, '#55535a'); at(6, 6, '#55535a'); break;
    case G.SALJU: if (r < 0.4) at((r * 15 | 0) % 7, 5); break;
    case G.GURUN: { const py = 2 + ((r * 4) | 0); for (let px = 1; px < 6; px++) at(px, py + (px % 2)); break; }
    case G.RAWA: if (r < 0.5) { at(2, 3); at(3, 3); at(3, 4); at(4, 4); } break;
    case G.KAWAH: if (r < 0.35) at((r * 20 | 0) % 7, 4); break;
    case G.ABU: if (r < 0.5) { at(2, 5); at(5, 2); } break;
  }
  // foam where water meets land, so coasts read clearly
  if (isWater(g)) {
    c.fillStyle = 'rgba(255,255,255,0.55)';
    const land = (dx: number, dy: number) => inb(x + dx, y + dy) && !isWater(w.ground[idx(x + dx, y + dy)]);
    if (land(0, -1)) c.fillRect(x * PX, y * PX, PX, 1);
    if (land(0, 1)) c.fillRect(x * PX, y * PX + PX - 1, PX, 1);
    if (land(-1, 0)) c.fillRect(x * PX, y * PX, 1, PX);
    if (land(1, 0)) c.fillRect(x * PX + PX - 1, y * PX, 1, PX);
    if (g === G.LAUT) {
      const shallow = (dx: number, dy: number) => inb(x + dx, y + dy) && w.ground[idx(x + dx, y + dy)] === G.AIR;
      c.fillStyle = 'rgba(102,178,224,0.35)';
      if (shallow(0, -1)) c.fillRect(x * PX, y * PX, PX, 2);
      if (shallow(0, 1)) c.fillRect(x * PX, y * PX + PX - 2, PX, 2);
      if (shallow(-1, 0)) c.fillRect(x * PX, y * PX, 2, PX);
      if (shallow(1, 0)) c.fillRect(x * PX + PX - 2, y * PX, 2, PX);
    }
  } else if (g !== G.GUNUNG) {
    // a darker lip on land above water gives a little depth
    if (inb(x, y + 1) && isWater(w.ground[idx(x, y + 1)])) { c.fillStyle = 'rgba(60,45,30,0.35)'; c.fillRect(x * PX, y * PX + PX - 1, PX, 1); }
  }
}

function sync(w: World) {
  if (!cv) {
    cv = document.createElement('canvas'); cv.width = W * PX; cv.height = H * PX; cx = cv.getContext('2d')!;
    fog = document.createElement('canvas'); fog.width = W; fog.height = H; fx = fog.getContext('2d')!;
  }
  const n = W * H;
  if (lastWorld !== w || !last) {
    last = new Int16Array(n).fill(-1); lastSeen = new Uint8Array(n).fill(2); lastWorld = w;
  }
  const dirty: number[] = [];
  for (let i = 0; i < n; i++) if (last[i] !== w.ground[i]) { last[i] = w.ground[i]; dirty.push(i); }
  if (dirty.length) {
    const rep = new Set<number>();
    for (const i of dirty) {
      const x = i % W, y = (i / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (inb(x + dx, y + dy)) rep.add(idx(x + dx, y + dy));
    }
    for (const i of rep) paint(w, i % W, (i / W) | 0);
  }
  for (let i = 0; i < n; i++) {
    const v = w.seen[i] ? 1 : 0;
    if (lastSeen![i] === v) continue;
    lastSeen![i] = v;
    fx!.clearRect(i % W, (i / W) | 0, 1, 1);
    if (!v) { fx!.fillStyle = 'rgba(28,34,48,0.3)'; fx!.fillRect(i % W, (i / W) | 0, 1, 1); }
  }
}

/** Draw the ground for the visible tile range. The context must already be in tile units. */
export function drawTerrain(ctx: CanvasRenderingContext2D, w: World, x0: number, y0: number, x1: number, y1: number) {
  sync(w);
  const sm = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(cv!, x0 * PX, y0 * PX, (x1 - x0) * PX, (y1 - y0) * PX, x0, y0, x1 - x0, y1 - y0);
  ctx.imageSmoothingEnabled = sm;
}

/** Places Inti has never seen are dimmed; the player (as god) still sees the whole world. */
export function drawFog(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  if (!fog) return;
  const sm = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(fog, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  ctx.imageSmoothingEnabled = sm;
}

/** A tiny overview image of the world (1 pixel per tile) for the minimap. */
export function terrainCanvas(): HTMLCanvasElement | null { return cv; }

/** A small pixel-art swatch of a ground type, for the god-power buttons. */
const swatchCache = new Map<number, string>();
export function swatch(g: number): string {
  const hit = swatchCache.get(g);
  if (hit) return hit;
  const c = document.createElement('canvas'); c.width = 8; c.height = 8;
  const x = c.getContext('2d')!;
  const pal = PAL[g] ?? PAL[0];
  for (let py = 0; py < 8; py++) for (let px = 0; px < 8; px++) { const r = h3(px + 31, py + 17, g); x.fillStyle = pal[r < 0.45 ? 0 : r < 0.7 ? 1 : r < 0.9 ? 2 : 3]; x.fillRect(px, py, 1, 1); }
  const acc = ACCENT[g];
  if (acc) { x.fillStyle = acc; x.fillRect(2, 3, 1, 1); x.fillRect(5, 5, 1, 1); x.fillRect(3, 6, 2, 1); }
  const url = c.toDataURL();
  swatchCache.set(g, url);
  return url;
}
