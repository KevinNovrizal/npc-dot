import type { Rng } from './rng';
import { G, GROUND, H, W, idx, inb, isBlocked, isWater, type World } from './world';
import { destroyVillage, forgetVillageCache, witness, type Civ, type CivCtx } from './civ';
import type { Fauna } from './fauna';

/** Seasons, weather and disasters. Everything here can also be called by the player's god powers. */
export interface Cloud { id: number; x: number; y: number; r: number; vx: number; vy: number; ttl: number; rain: boolean; storm: boolean }
export interface Fx { k: 'petir' | 'meteor' | 'gempa' | 'berkah' | 'kutuk' | 'wabah' | 'ledak' | 'banjir' | 'lahir'; x: number; y: number; t: number; dur: number; r: number }
export interface Nature {
  clouds: Cloud[]; fire: { i: number; t: number }[]; flood: { i: number; g: number; t: number }[];
  drought: number; fx: Fx[]; nextId: number; outbreaks: number;
}
export function newNature(): Nature { return { clouds: [], fire: [], flood: [], drought: 0, fx: [], nextId: 1, outbreaks: 0 }; }

export interface NatureEnv {
  rng: Rng; tick: number; day: number; season: number;
  world: World; civ: Civ; fauna: Fauna; nature: Nature;
  hist(text: string, kind: string): void;
  civCtx(): CivCtx;
  onStructChange(): void;
  hurtAgentsAt(x: number, y: number, r: number, dmg: number, why: string): void;
}

export const rainAt = (n: Nature, x: number, y: number) => n.clouds.some((c) => c.rain && Math.hypot(c.x - x, c.y - y) < c.r);
const fx = (n: Nature, k: Fx['k'], x: number, y: number, tick: number, dur: number, r = 1) => { n.fx.push({ k, x, y, t: tick, dur, r }); if (n.fx.length > 40) n.fx.shift(); };

// ─────────────────────────────── per-tick update
export function stepNature(e: NatureEnv) {
  const { nature: n, rng, world: w, tick } = e;
  // clouds drift with the wind
  const spawn = [0.0022, 0.0007, 0.0028, 0.0018][e.season] * (n.drought > 0 ? 0.1 : 1);
  if (rng.chance(spawn) && n.clouds.length < 9) {
    const storm = e.season === 2 ? rng.chance(0.35) : e.season === 0 ? rng.chance(0.12) : false;
    n.clouds.push({ id: n.nextId++, x: -6, y: 4 + rng.next() * (H - 8), r: 4 + rng.next() * 5, vx: 0.012 + rng.next() * 0.02, vy: (rng.next() - 0.5) * 0.006, ttl: 2400 * 2, rain: rng.chance(0.7) || storm, storm });
  }
  for (const c of n.clouds) {
    c.x += c.vx; c.y += c.vy; c.ttl--;
    if (c.storm && rng.chance(0.0016)) {
      const a = rng.next() * Math.PI * 2, d = rng.next() * c.r;
      lightning(e, c.x + Math.cos(a) * d, c.y + Math.sin(a) * d, false);
    }
  }
  n.clouds = n.clouds.filter((c) => c.ttl > 0 && c.x < W + 10);
  if (n.drought > 0) n.drought--;
  // fire
  if (tick % 8 === 0 && n.fire.length) stepFire(e);
  // floods recede
  if (tick % 30 === 0 && n.flood.length) {
    for (const f of n.flood) f.t -= 30;
    const done = n.flood.filter((f) => f.t <= 0);
    if (done.length) {
      for (const f of done) if (w.ground[f.i] === G.AIR) w.ground[f.i] = f.g === G.HUTAN ? G.RAWA : f.g;
      n.flood = n.flood.filter((f) => f.t > 0);
    }
  }
  // rain helps plants; burnt land slowly greens again
  if (tick % 60 === 0) {
    for (const c of n.clouds) {
      if (!c.rain) continue;
      for (let k = 0; k < 8; k++) {
        const x = Math.floor(c.x + (rng.next() - 0.5) * c.r * 2), y = Math.floor(c.y + (rng.next() - 0.5) * c.r * 2);
        if (!inb(x, y)) continue;
        const i = idx(x, y), o = w.obj[i], s = w.st[i];
        if (o && (o.t === 'bush' || o.t === 'reed') && o.amt < 4) o.amt++;
        if (s && (s.t === 'farm' || s.t === 'ladang') && s.crop >= 0 && s.crop < 1) s.crop = Math.min(1, s.crop + 0.08);
        if (!o && !s && w.ground[i] === G.GURUN && rng.chance(0.02)) w.ground[i] = G.RUMPUT;
      }
    }
    for (let k = 0; k < 160; k++) {
      const i = rng.int(W * H);
      if (w.ground[i] === G.ABU && rng.chance(0.15)) { w.ground[i] = G.RUMPUT; if (!w.obj[i] && !w.st[i] && rng.chance(0.1)) w.obj[i] = { t: 'tree', amt: 4 }; }
    }
  }
  n.fx = n.fx.filter((f) => tick - f.t < f.dur);
  // once a day: weather events, natural disasters and disease
  if (tick % 2400 === 1500) dailyNature(e);
}

function dailyNature(e: NatureEnv) {
  const { rng, nature: n, civ } = e;
  if (e.season === 1 && n.drought <= 0 && rng.chance(0.18)) {
    n.drought = 2400 * 2;
    e.hist('Kemarau panjang melanda dunia. Ladang mengering.', 'bencana');
  }
  // dry forests catch fire on their own sometimes
  if ((e.season === 1 || n.drought > 0) && rng.chance(n.drought > 0 ? 0.25 : 0.08)) {
    for (let k = 0; k < 60; k++) {
      const i = rng.int(W * H);
      if (e.world.obj[i]?.t === 'tree' && Math.hypot((i % W) - W / 2, ((i / W) | 0) - H / 2) > 10) { ignite(n, i, 220); e.hist('Hutan terbakar karena udara yang terlalu kering.', 'bencana'); break; }
    }
  }
  if (rng.chance(0.025)) { const p = randomLand(e); if (p) quake(e, p.x, p.y, 4 + rng.int(3), false); }
  if (rng.chance(0.008)) { const p = randomLand(e); if (p) meteor(e, p.x, p.y, false); }
  if ((e.season === 0 || e.season === 2) && rng.chance(0.07)) { const p = randomCoast(e); if (p) flood(e, p.x, p.y, 4, false); }
  // disease in crowded villages
  for (const v of civ.villages) if (v.pop > 45 && !v.sick && rng.chance(0.012 * (v.pop / 45))) { v.sick = 3; n.outbreaks++; e.hist(`Wabah muncul di ${v.name} yang padat.`, 'bencana'); }
  stepPlague(e);
}

function stepPlague(e: NatureEnv) {
  const { civ, rng } = e;
  for (const v of civ.villages) {
    if (v.sick <= 0) continue;
    const t = civ.tribes.find((x) => x.id === v.tribe)!;
    const res = Math.min(0.85, t.bonus.medicine + t.immune);
    const healthy = Math.max(0, v.pop - v.sick);
    const inf = Math.min(healthy, v.sick * 0.7 * (1 - res) * (healthy / Math.max(1, v.pop)) * 1.6);
    const die = v.sick * (0.12 * (1 - res));
    const rec = v.sick * (0.25 + res * 0.3);
    v.sick = Math.max(0, v.sick + inf - die - rec);
    v.pop = Math.max(0, v.pop - die);
    v.happy = Math.max(0, v.happy - 0.1);
    if (v.sick < 0.6) {
      v.sick = 0;
      if (t.immune < 0.5) { t.immune += 0.2; e.hist(`${v.name} selamat dari wabah. ${t.kingdom ? 'Kerajaan' : 'Suku'} ${t.name} belajar merawat orang sakit.`, 'bencana'); }
      continue;
    }
    for (const o of civ.villages) if (o !== v && !o.sick && Math.hypot(o.x - v.x, o.y - v.y) < 16 && rng.chance(0.12)) o.sick = 1.5;
  }
}

function randomLand(e: NatureEnv) {
  for (let k = 0; k < 80; k++) {
    const x = e.rng.int(W), y = e.rng.int(H);
    if (!isBlocked(e.world.ground[idx(x, y)]) && Math.hypot(x - W / 2, y - H / 2) > 12) return { x, y };
  }
  return null;
}
function randomCoast(e: NatureEnv) {
  for (let k = 0; k < 200; k++) {
    const x = e.rng.int(W), y = e.rng.int(H);
    if (!isWater(e.world.ground[idx(x, y)])) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (inb(x + dx, y + dy) && !isWater(e.world.ground[idx(x + dx, y + dy)]) && Math.hypot(x - W / 2, y - H / 2) > 12) return { x, y };
  }
  return null;
}

// ─────────────────────────────── fire
export function ignite(n: Nature, i: number, t = 160) {
  if (n.fire.length > 500 || n.fire.some((f) => f.i === i)) return;
  n.fire.push({ i, t });
}
function flammable(e: NatureEnv, i: number): number {
  const w = e.world;
  const o = w.obj[i], s = w.st[i], g = w.ground[i];
  if (isWater(g) || g === G.GUNUNG) return 0;
  let p = 0;
  if (o) p = o.t === 'tree' ? 0.24 : o.t === 'bush' || o.t === 'reed' ? 0.16 : 0;
  if (s && s.t !== 'balai') p = Math.max(p, s.t === 'wall' && s.mat !== 'kayu' ? 0.03 : 0.22);
  if (!p) p = g === G.HUTAN ? 0.05 : g === G.RUMPUT ? 0.01 : 0;
  const dry = e.season === 1 ? 1.6 : e.season === 3 ? 0.5 : 1;
  return p * dry * (e.nature.drought > 0 ? 1.8 : 1);
}
function stepFire(e: NatureEnv) {
  const { nature: n, world: w, rng } = e;
  const add: number[] = [];
  let changed = false;
  for (const f of n.fire) {
    f.t -= 8;
    const x = f.i % W, y = (f.i / W) | 0;
    if (rainAt(n, x + 0.5, y + 0.5)) { f.t = Math.min(f.t, 0); continue; }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!inb(nx, ny)) continue;
      const j = idx(nx, ny);
      if (rng.chance(flammable(e, j) * 0.09)) add.push(j);
    }
    if (f.t <= 0) {
      const o = w.obj[f.i], s = w.st[f.i];
      if (o && o.t !== 'rock' && o.t !== 'crystal' && o.t !== 'clay') w.obj[f.i] = null;
      if (s && s.t !== 'balai') {
        if (s.own) { const v = e.civ.villages.find((q) => q.id === s.own); if (v) v.pop = Math.max(0, v.pop - (s.t === 'rumah' ? 1.5 : 0.3)); }
        w.st[f.i] = null; changed = true;
      }
      if (w.ground[f.i] === G.HUTAN || w.ground[f.i] === G.RUMPUT) w.ground[f.i] = G.ABU;
      // animals caught in the fire die
      const an = e.fauna.animals.filter((a) => Math.floor(a.x) === x && Math.floor(a.y) === y && !a.tame);
      for (const a of an) e.fauna.animals.splice(e.fauna.animals.indexOf(a), 1);
      e.hurtAgentsAt(x + 0.5, y + 0.5, 1, 12, 'api');
    }
  }
  n.fire = n.fire.filter((f) => f.t > 0);
  for (const j of add) ignite(n, j, 90 + rng.int(90));
  if (changed) { e.onStructChange(); forgetVillageCache(); }
}

// ─────────────────────────────── disasters (also god powers)
export function lightning(e: NatureEnv, x: number, y: number, god: boolean) {
  const { nature: n, world: w } = e;
  const cx = Math.floor(x), cy = Math.floor(y);
  if (!inb(cx, cy)) return;
  fx(n, 'petir', x, y, e.tick, 40);
  const i = idx(cx, cy);
  if (w.obj[i]?.t === 'tree' || w.obj[i]?.t === 'bush' || (w.st[i] && w.st[i]!.t !== 'balai') || (!rainAt(n, x, y) && w.ground[i] === G.HUTAN)) ignite(n, i, 200);
  for (const a of [...e.fauna.animals]) if (Math.hypot(a.x - x, a.y - y) < 1.4) e.fauna.animals.splice(e.fauna.animals.indexOf(a), 1);
  e.hurtAgentsAt(x, y, 1.5, 30, 'petir');
  for (const v of e.civ.villages) if (Math.hypot(v.x - x, v.y - y) < 2.5) v.pop = Math.max(0, v.pop - 1);
  witness(e.civ, e.civCtx(), x, y, 3, 'Dewa Petir', god ? -0.5 : -0.2);
}

export function meteor(e: NatureEnv, x: number, y: number, god: boolean) {
  const { nature: n, world: w, rng } = e;
  fx(n, 'meteor', x, y, e.tick, 90, 3);
  const r = 2.6;
  let ruined = 0;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const nx = Math.floor(x) + dx, ny = Math.floor(y) + dy;
    if (!inb(nx, ny)) continue;
    const d = Math.hypot(dx, dy), i = idx(nx, ny);
    if (d <= r) {
      if (!isWater(w.ground[i])) w.ground[i] = G.KAWAH;
      w.obj[i] = null;
      if (w.st[i]) { w.st[i] = null; ruined++; }
    } else if (d <= 4 && (w.obj[i]?.t === 'tree' || w.st[i])) ignite(n, i, 150);
  }
  for (let k = 0; k < 2 + rng.int(3); k++) {
    const nx = Math.floor(x) + rng.range(-2, 2), ny = Math.floor(y) + rng.range(-2, 2);
    if (inb(nx, ny) && w.ground[idx(nx, ny)] === G.KAWAH) w.obj[idx(nx, ny)] = { t: 'crystal', amt: 3 };
  }
  for (const a of [...e.fauna.animals]) if (Math.hypot(a.x - x, a.y - y) < r + 0.5) e.fauna.animals.splice(e.fauna.animals.indexOf(a), 1);
  e.hurtAgentsAt(x, y, r + 1, 60, 'meteor');
  for (const v of [...e.civ.villages]) {
    const d = Math.hypot(v.x - x, v.y - y);
    if (d < 1.5) destroyVillage(e.civ, e.civCtx(), v, `Meteor menghantam ${v.name} dan menghancurkannya.`);
    else if (d < 7) v.pop = Math.max(0, v.pop * (0.6 + d * 0.05));
  }
  if (ruined) { e.onStructChange(); forgetVillageCache(); }
  e.hist(god ? 'Meteor dijatuhkan dari langit. Kawahnya penuh kristal.' : 'Sebuah meteor jatuh dari langit, meninggalkan kawah berkristal.', 'bencana');
  witness(e.civ, e.civCtx(), x, y, 10, 'Bintang Jatuh', -0.4);
}

export function quake(e: NatureEnv, x: number, y: number, r: number, god: boolean) {
  const { nature: n, world: w, rng } = e;
  fx(n, 'gempa', x, y, e.tick, 120, r);
  let ruined = 0;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const nx = Math.floor(x) + dx, ny = Math.floor(y) + dy;
    if (!inb(nx, ny) || Math.hypot(dx, dy) > r) continue;
    const i = idx(nx, ny), s = w.st[i];
    if (s && s.t !== 'balai' && rng.chance(0.45)) { w.st[i] = null; ruined++; if (s.own) { const v = e.civ.villages.find((q) => q.id === s.own); if (v) v.pop = Math.max(0, v.pop - 1); } }
    // the land itself moves: hills rise, cracks open
    const g = w.ground[i];
    if (!s && rng.chance(0.08)) {
      if (g === G.RUMPUT || g === G.GURUN) w.ground[i] = G.BUKIT;
      else if (g === G.BUKIT) w.ground[i] = rng.chance(0.4) ? G.GUNUNG : G.KAWAH;
      if (w.ground[i] === G.GUNUNG) w.obj[i] = null;
      if (rng.chance(0.3) && !w.obj[i] && !isBlocked(w.ground[i])) w.obj[i] = { t: 'rock', amt: 5 };
    }
  }
  e.hurtAgentsAt(x, y, r, 20, 'gempa');
  if (ruined) { e.onStructChange(); forgetVillageCache(); }
  e.hist(`${god ? 'Gempa dibangkitkan' : 'Gempa mengguncang tanah'}${ruined ? ` dan meruntuhkan ${ruined} bangunan` : ''}.`, 'bencana');
  witness(e.civ, e.civCtx(), x, y, r, 'Raksasa Bumi', -0.4);
}

export function flood(e: NatureEnv, x: number, y: number, r: number, god: boolean) {
  const { nature: n, world: w } = e;
  fx(n, 'banjir', x, y, e.tick, 120, r);
  let drowned = 0, cnt = 0;
  const low = new Set<number>([G.PANTAI, G.RAWA, G.RUMPUT, G.HUTAN, G.ABU, G.GURUN]);
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const nx = Math.floor(x) + dx, ny = Math.floor(y) + dy;
    if (!inb(nx, ny) || Math.hypot(dx, dy) > r) continue;
    const i = idx(nx, ny), g = w.ground[i];
    if (!low.has(g)) continue;
    // only land that touches water, or is close to the center, floods
    let wet = Math.hypot(dx, dy) < r * 0.5;
    for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (inb(nx + ax, ny + ay) && isWater(w.ground[idx(nx + ax, ny + ay)])) wet = true;
    if (!wet) continue;
    n.flood.push({ i, g, t: 2400 * 0.8 + e.rng.int(800) });
    w.ground[i] = G.AIR; cnt++;
    const s = w.st[i];
    if (s && s.t !== 'balai') { w.st[i] = null; drowned++; if (s.own) { const v = e.civ.villages.find((q) => q.id === s.own); if (v) v.pop = Math.max(0, v.pop - 1); } }
    if (w.obj[i] && w.obj[i]!.t !== 'tree' && w.obj[i]!.t !== 'rock') w.obj[i] = null;
  }
  for (const f of n.fire) if (Math.hypot((f.i % W) - x, ((f.i / W) | 0) - y) < r + 2) f.t = 0;
  if (drowned) { e.onStructChange(); forgetVillageCache(); }
  if (cnt) e.hist(`${god ? 'Banjir didatangkan' : 'Banjir besar'} menenggelamkan ${cnt} petak tanah${drowned ? ` dan ${drowned} bangunan` : ''}.`, 'bencana');
  witness(e.civ, e.civCtx(), x, y, r, 'Dewi Air', -0.3);
}

export function rain(e: NatureEnv, x: number, y: number, storm: boolean) {
  e.nature.clouds.push({ id: e.nature.nextId++, x, y, r: 5, vx: 0.004, vy: 0, ttl: 2400, rain: true, storm });
  witness(e.civ, e.civCtx(), x, y, 6, storm ? 'Dewa Badai' : 'Dewi Hujan', storm ? -0.1 : 0.4);
}

export function plague(e: NatureEnv, x: number, y: number) {
  fx(e.nature, 'wabah', x, y, e.tick, 120, 3);
  let hit = false;
  for (const v of e.civ.villages) if (Math.hypot(v.x - x, v.y - y) < 8) { v.sick += Math.max(3, v.pop * 0.15); hit = true; }
  for (const a of [...e.fauna.animals]) if (Math.hypot(a.x - x, a.y - y) < 4 && e.rng.chance(0.5)) e.fauna.animals.splice(e.fauna.animals.indexOf(a), 1);
  if (hit) { e.nature.outbreaks++; e.hist('Wabah dikirim ke dunia.', 'bencana'); }
  witness(e.civ, e.civCtx(), x, y, 6, 'Dewa Penyakit', -0.6);
}

export const seasonOf = (day: number, YEAR_DAYS = 8) => Math.floor(((day - 1) % YEAR_DAYS) / (YEAR_DAYS / 4));
export const yearOf = (day: number, YEAR_DAYS = 8) => Math.floor((day - 1) / YEAR_DAYS) + 1;
export { GROUND };
