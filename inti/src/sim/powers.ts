import { G, GROUND, H, W, idx, inb, isBlocked, isWater, type ObjType } from './world';
import { OBJ_AMT } from './world';
import { declareWar, destroyVillage, findSite, forgetVillageCache, foundTribe, makePeace, nearestOtherTribe, tribeOf, tribeTitle, villageAt, witness, claim } from './civ';
import { flood, ignite, lightning, meteor, plague, quake, rain } from './nature';
import { randomGenome, spawn, speciesName, traits } from './fauna';
import { civCtx, core, dayOf, hist, invalidateJobs, natureEnv, type State } from './sim';

/** The player's god powers. The player never controls a creature directly, only the world. */
export type PowerCat = 'tanah' | 'alam' | 'bencana' | 'hidup' | 'dunia';
export interface PowerDef { id: string; name: string; icon: string; cat: PowerCat; brush: boolean; desc: string; ground?: number }
export const POWER_CATS: { id: PowerCat; name: string }[] = [
  { id: 'tanah', name: 'Tanah' }, { id: 'alam', name: 'Alam' }, { id: 'hidup', name: 'Kehidupan' }, { id: 'bencana', name: 'Bencana' }, { id: 'dunia', name: 'Takdir' },
];
const GROUND_POWERS: [number, string][] = [
  [G.RUMPUT, 'rumput'], [G.HUTAN, 'hutan'], [G.PANTAI, 'pasir'], [G.GURUN, 'gurun'], [G.RAWA, 'rawa'], [G.SALJU, 'salju'], [G.BUKIT, 'bukit'], [G.GUNUNG, 'gunung'], [G.AIR, 'air'], [G.LAUT, 'laut'],
];
export const POWERS: PowerDef[] = [
  ...GROUND_POWERS.map(([g, id]) => ({ id: `g:${id}`, name: GROUND[g].name, icon: '', cat: 'tanah' as const, brush: true, desc: GROUND[g].desc, ground: g })),
  { id: 'hujan', name: 'Hujan', icon: '🌧️', cat: 'alam', brush: false, desc: 'Awan hujan: tanaman tumbuh, api padam.' },
  { id: 'badai', name: 'Badai', icon: '⛈️', cat: 'alam', brush: false, desc: 'Awan badai yang membawa petir.' },
  { id: 'pohon', name: 'Pohon', icon: '🌳', cat: 'alam', brush: true, desc: 'Menanam pohon.' },
  { id: 'semak', name: 'Semak buah', icon: '🍓', cat: 'alam', brush: true, desc: 'Menanam semak berbuah.' },
  { id: 'batu', name: 'Batu', icon: '🪨', cat: 'alam', brush: true, desc: 'Menaruh bongkah batu.' },
  { id: 'kristal', name: 'Kristal', icon: '💎', cat: 'alam', brush: true, desc: 'Menaruh kristal, sumber ilmu.' },
  { id: 'hapus', name: 'Hapus', icon: '🧽', cat: 'alam', brush: true, desc: 'Menghapus benda dan bangunan.' },
  { id: 'manusia', name: 'Manusia', icon: '🧑', cat: 'hidup', brush: false, desc: 'Menurunkan suku baru di tempat ini.' },
  { id: 'hewan', name: 'Makhluk baru', icon: '🦎', cat: 'hidup', brush: false, desc: 'Menciptakan spesies hewan yang belum pernah ada.' },
  { id: 'berkah', name: 'Berkah', icon: '✨', cat: 'hidup', brush: false, desc: 'Makanan melimpah, penyakit sembuh, hati senang.' },
  { id: 'kutuk', name: 'Kutukan', icon: '💀', cat: 'hidup', brush: false, desc: 'Lumbung busuk dan hewan menjadi buas.' },
  { id: 'petir', name: 'Petir', icon: '⚡', cat: 'bencana', brush: false, desc: 'Menyambar dan bisa membakar.' },
  { id: 'api', name: 'Api', icon: '🔥', cat: 'bencana', brush: true, desc: 'Menyalakan api yang menjalar.' },
  { id: 'meteor', name: 'Meteor', icon: '☄️', cat: 'bencana', brush: false, desc: 'Kawah besar penuh kristal.' },
  { id: 'gempa', name: 'Gempa', icon: '🌋', cat: 'bencana', brush: false, desc: 'Meruntuhkan bangunan, mengubah tanah.' },
  { id: 'banjir', name: 'Banjir', icon: '🌊', cat: 'bencana', brush: false, desc: 'Air meluap dari tepi danau atau laut.' },
  { id: 'wabah', name: 'Wabah', icon: '🦠', cat: 'bencana', brush: false, desc: 'Penyakit menyebar antar desa.' },
  { id: 'hasut', name: 'Hasut perang', icon: '⚔️', cat: 'dunia', brush: false, desc: 'Ketuk sebuah desa: rajanya membenci tetangga terdekat.' },
  { id: 'damai', name: 'Damaikan', icon: '🕊️', cat: 'dunia', brush: false, desc: 'Ketuk sebuah desa: semua perangnya berakhir.' },
  { id: 'sekutu', name: 'Persaudaraan', icon: '🤝', cat: 'dunia', brush: false, desc: 'Ketuk sebuah desa: ia menyukai semua tetangganya.' },
];
export const powerById = (id: string) => POWERS.find((p) => p.id === id);

function cells(x: number, y: number, size: number): number[] {
  const out: number[] = [];
  const r = size - 0.5;
  for (let dy = -size; dy <= size; dy++) for (let dx = -size; dx <= size; dx++) {
    const nx = Math.floor(x) + dx, ny = Math.floor(y) + dy;
    if (inb(nx, ny) && Math.hypot(dx, dy) <= Math.max(0.5, r)) out.push(idx(nx, ny));
  }
  return out;
}

/** Apply a power at a world position. Returns a short message for the player (or null). */
export function applyPower(s: State, id: string, x: number, y: number, size: number): string | null {
  const p = powerById(id);
  if (!p || !inb(Math.floor(x), Math.floor(y))) return null;
  const w = s.world;
  const ne = natureEnv(s);
  const cc = civCtx(s);
  const rng = cc.rng;
  let msg: string | null = null;
  let structs = false;
  if (p.ground !== undefined) {
    for (const i of cells(x, y, size)) {
      if (w.ground[i] === p.ground) continue;
      w.ground[i] = p.ground;
      if (isBlocked(p.ground)) {
        w.obj[i] = null;
        const st = w.st[i];
        if (st) {
          if (st.t === 'balai' && st.own) { const v = s.civ.villages.find((q) => q.id === st.own); if (v) destroyVillage(s.civ, cc, v, `${v.name} lenyap ditelan ${GROUND[p.ground].name.toLowerCase()}.`); }
          w.st[i] = null; structs = true;
        }
      }
      if (p.ground === G.HUTAN && !w.obj[i] && !w.st[i] && rng.chance(0.45)) w.obj[i] = { t: 'tree', amt: OBJ_AMT.tree };
    }
    s.nature.flood = s.nature.flood.filter((f) => w.ground[f.i] === G.AIR);
  } else switch (id) {
    case 'pohon': case 'semak': case 'batu': case 'kristal': {
      const t: ObjType = id === 'pohon' ? 'tree' : id === 'semak' ? 'bush' : id === 'batu' ? 'rock' : 'crystal';
      for (const i of cells(x, y, size)) if (!w.obj[i] && !w.st[i] && !isBlocked(w.ground[i]) && (size === 0 || rng.chance(0.6))) w.obj[i] = { t, amt: OBJ_AMT[t] };
      break;
    }
    case 'hapus':
      for (const i of cells(x, y, size)) {
        w.obj[i] = null;
        const st = w.st[i];
        if (st && st.t !== 'balai') { w.st[i] = null; structs = true; }
      }
      break;
    case 'hujan': rain(ne, x, y, false); msg = 'Awan hujan turun.'; break;
    case 'badai': rain(ne, x, y, true); msg = 'Badai datang.'; break;
    case 'petir': lightning(ne, x, y, true); break;
    case 'api': for (const i of cells(x, y, size)) if (!isWater(w.ground[i])) ignite(s.nature, i, 200); msg = 'Api menyala.'; break;
    case 'meteor': meteor(ne, x, y, true); msg = 'Meteor jatuh!'; break;
    case 'gempa': quake(ne, x, y, 5, true); msg = 'Tanah berguncang.'; break;
    case 'banjir': flood(ne, x, y, 5, true); msg = 'Air meluap.'; break;
    case 'wabah': plague(ne, x, y); msg = 'Wabah menyebar.'; break;
    case 'manusia': {
      const cx = Math.floor(x), cy = Math.floor(y);
      if (isBlocked(w.ground[idx(cx, cy)])) { msg = 'Manusia butuh daratan.'; break; }
      const near = s.civ.villages.find((v) => Math.hypot(v.x - x, v.y - y) < 7);
      const home = cc.home;
      if (near || Math.hypot(home.x - x, home.y - y) < 9) {
        const site = findSite(w, s.civ, rng, x, y, 4, 12, home);
        if (!site) { msg = 'Terlalu dekat dengan desa lain.'; break; }
        x = site.x; y = site.y;
      }
      const t = foundTribe(s.civ, cc, Math.floor(x), Math.floor(y), { founder: 'Langit', pop: 7, known: ['kayu', 'batu', 'serat', 'buah'], faith: rng.chance(0.6) ? 'Sang Pencipta' : null });
      hist(s, `Manusia diturunkan dari langit dan menjadi Suku ${t.name}.`, 'suku');
      s.nature.fx.push({ k: 'lahir', x, y, t: s.tick, dur: 90, r: 2 });
      structs = true;
      msg = `Suku ${t.name} lahir.`;
      break;
    }
    case 'hewan': {
      const f = s.fauna;
      const g = randomGenome(rng);
      const taken = new Set(Object.values(f.species).map((q) => q.name));
      const name = speciesName(rng, taken);
      const sid = `god${dayOf(s)}_${s.tick}`;
      f.species[sid] = { id: sid, name, g, parent: null, bred: false, born: dayOf(s), by: 'langit' };
      let n = 0;
      for (let k = 0; k < 12 && n < 4; k++) {
        const nx = Math.floor(x) + rng.range(-2, 2), ny = Math.floor(y) + rng.range(-2, 2);
        if (!inb(nx, ny) || isBlocked(w.ground[idx(nx, ny)])) continue;
        f.animals.push(spawn(f, sid, { ...g, hue: (g.hue + rng.range(-8, 8) + 360) % 360 }, nx + 0.5, ny + 0.5, rng)); n++;
      }
      if (!n) { delete f.species[sid]; msg = 'Makhluk butuh daratan.'; break; }
      hist(s, `Makhluk baru diciptakan: ${name} (${traits(g).join(', ')}).`, 'hewan');
      s.nature.fx.push({ k: 'lahir', x, y, t: s.tick, dur: 90, r: 2 });
      msg = `${name} diciptakan.`;
      break;
    }
    case 'berkah': {
      for (const v of s.civ.villages) if (Math.hypot(v.x - x, v.y - y) < 9) { v.food += v.pop * 4 + 10; v.happy = 1; v.sick = 0; }
      for (const a of s.agents) if (Math.hypot(a.x - x, a.y - y) < 5) { a.kenyang = 100; a.tenaga = 100; }
      for (const a of s.fauna.animals) if (Math.hypot(a.x - x, a.y - y) < 5) a.full = 100;
      for (const i of cells(x, y, 3)) if (!w.obj[i] && !w.st[i] && GROUND[w.ground[i]].grass && rng.chance(0.15)) w.obj[i] = { t: 'bush', amt: OBJ_AMT.bush };
      witness(s.civ, cc, x, y, 6, 'Sang Pemberi', 0.8);
      s.nature.fx.push({ k: 'berkah', x, y, t: s.tick, dur: 90, r: 4 });
      msg = 'Berkah turun.';
      break;
    }
    case 'kutuk': {
      for (const v of s.civ.villages) if (Math.hypot(v.x - x, v.y - y) < 9) { v.food *= 0.35; v.happy = Math.max(0, v.happy - 0.5); }
      for (const a of s.fauna.animals) if (Math.hypot(a.x - x, a.y - y) < 6 && !a.tame) a.g.temper = Math.min(1, a.g.temper + 0.5);
      witness(s.civ, cc, x, y, 6, 'Sang Penghukum', -0.8);
      s.nature.fx.push({ k: 'kutuk', x, y, t: s.tick, dur: 90, r: 4 });
      msg = 'Kutukan dijatuhkan.';
      break;
    }
    case 'hasut': case 'damai': case 'sekutu': {
      const v = villageAt(s.civ, x, y, 3);
      if (!v) { msg = 'Ketuk sebuah desa.'; break; }
      const t = tribeOf(s.civ, v.tribe)!;
      if (id === 'hasut') {
        const o = nearestOtherTribe(s.civ, t);
        if (!o) { msg = 'Tidak ada tetangga untuk dimusuhi.'; break; }
        t.rel[o.id] = -100; o.rel[t.id] = Math.min(o.rel[t.id] ?? 0, -60);
        declareWar(s.civ, cc, t, o, ', terbakar bisikan dari langit');
        msg = `${tribeTitle(t)} berperang dengan ${tribeTitle(o)}.`;
      } else if (id === 'damai') {
        for (const e of [...t.wars]) { const o = tribeOf(s.civ, e); if (o) makePeace(s.civ, cc, t, o); }
        for (const k of Object.keys(t.rel)) t.rel[k] = Math.max(t.rel[k], 0);
        msg = `${tribeTitle(t)} memilih damai.`;
      } else {
        for (const o of s.civ.tribes) if (o.alive && o.id !== t.id) { t.rel[o.id] = Math.max(t.rel[o.id] ?? 0, 70); o.rel[t.id] = Math.max(o.rel[t.id] ?? 0, 40); }
        msg = `${tribeTitle(t)} merasa bersaudara dengan tetangganya.`;
      }
      break;
    }
  }
  if (structs) { invalidateJobs(); forgetVillageCache(); claim(s.civ, w); }
  // Inti notices big acts of the sky
  if (p.cat === 'bencana' || p.cat === 'hidup') {
    const c = core(s);
    if (Math.hypot(c.x - x, c.y - y) < 14 && !c.mind.facts[`langit:${id}`]) c.mind.facts[`langit:${id}`] = { id: `langit:${id}`, text: `Ada kekuatan di langit yang bisa mendatangkan ${p.name.toLowerCase()}.`, kind: 'alam', day: dayOf(s), by: c.name };
  }
  s.rng = rng.s;
  void H; void W;
  return msg;
}
