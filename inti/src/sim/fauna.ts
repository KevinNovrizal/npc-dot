import type { Rng } from './rng';
import { CX, CY, GROUND, H, W, idx, inb, walkable, type World } from './world';

/**
 * Animals are not a hand-written list. Each world rolls its own species from a genome, and every
 * birth copies the parents' genes with mutation. When a lineage drifts far enough from its
 * ancestor it becomes a new species (in the wild) or a new breed (when Inti chooses the parents).
 */
export interface Genome {
  size: number; // 0.3 – 2.2
  speed: number; // 0.015 – 0.08 tiles/tick
  temper: number; // -1 shy … +1 aggressive
  fert: number; // 0 – 1
  product: number; // 0 – 1: how much it gives while alive
  ptype: number; // 0 milk, 1 eggs, 2 wool
  hue: number;
  legs: number; // 2 | 4 | 6
  pattern: number; // 0 plain, 1 spots, 2 stripes
}
export interface Species { id: string; name: string; g: Genome; parent: string | null; bred: boolean; born: number; by: string }
export interface Animal {
  id: number; sp: string; x: number; y: number; g: Genome; age: number; full: number;
  tame: boolean; tx: number; ty: number; mood: 'jalan' | 'lari' | 'serang' | 'ikut' | 'terjerat'; cd: number; follow: number;
}

export const PRODUCT = ['susu', 'telur', 'wol'] as const;
const SYL = ['ru', 'sa', 'ka', 'mi', 'lo', 'ta', 'ne', 'bu', 'ri', 'go', 'ya', 'po', 'ki', 'da', 'we', 'zu'];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function randomGenome(rng: Rng): Genome {
  return {
    size: 0.35 + rng.next() * 1.6, speed: 0.02 + rng.next() * 0.05, temper: rng.next() * 2 - 1, fert: 0.2 + rng.next() * 0.7,
    product: rng.next(), ptype: rng.int(3), hue: rng.int(360), legs: rng.pick([2, 4, 4, 6]), pattern: rng.int(3),
  };
}
export function genomeDistance(a: Genome, b: Genome): number {
  return Math.abs(a.size - b.size) / 1.6 + Math.abs(a.speed - b.speed) / 0.05 + Math.abs(a.temper - b.temper) / 2 +
    Math.abs(a.product - b.product) + (a.ptype !== b.ptype ? 0.6 : 0) + Math.min(Math.abs(a.hue - b.hue), 360 - Math.abs(a.hue - b.hue)) / 180 +
    (a.legs !== b.legs ? 0.6 : 0);
}
export function childGenome(a: Genome, b: Genome, rng: Rng, mut = 0.08, bias?: Partial<Genome>): Genome {
  const mix = (x: number, y: number, span: number) => (rng.chance(0.5) ? x : y) + (rng.next() - 0.5) * span * mut * 2;
  const g: Genome = {
    size: clamp(mix(a.size, b.size, 1.6), 0.3, 2.4), speed: clamp(mix(a.speed, b.speed, 0.05), 0.012, 0.09),
    temper: clamp(mix(a.temper, b.temper, 1.2), -1, 1), fert: clamp(mix(a.fert, b.fert, 1), 0.05, 1),
    product: clamp(mix(a.product, b.product, 1), 0, 1), ptype: rng.chance(0.03) ? rng.int(3) : rng.pick([a.ptype, b.ptype]),
    hue: ((rng.chance(0.5) ? a.hue : b.hue) + Math.round((rng.next() - 0.5) * 40 * mut * 10) + 360) % 360,
    legs: rng.chance(0.02) ? rng.pick([2, 4, 6]) : rng.pick([a.legs, b.legs]), pattern: rng.chance(0.05) ? rng.int(3) : rng.pick([a.pattern, b.pattern]),
  };
  if (bias) for (const [k, v] of Object.entries(bias) as [keyof Genome, number][]) (g as any)[k] = (g as any)[k] * 0.7 + v * 0.3;
  return g;
}
export function speciesName(rng: Rng, taken: Set<string>): string {
  for (;;) {
    const n = rng.pick(SYL) + rng.pick(SYL) + (rng.chance(0.5) ? rng.pick(SYL) : '');
    const N = n[0].toUpperCase() + n.slice(1);
    if (!taken.has(N)) return N;
  }
}

/** Describe a genome the way an observer would. */
export function traits(g: Genome): string[] {
  const t: string[] = [];
  t.push(g.size < 0.6 ? 'kecil' : g.size < 1.2 ? 'sedang' : g.size < 1.7 ? 'besar' : 'raksasa');
  t.push(g.speed < 0.035 ? 'lambat' : g.speed < 0.06 ? 'gesit' : 'sangat cepat');
  t.push(g.temper < -0.4 ? 'penakut' : g.temper < 0.25 ? 'tenang' : g.temper < 0.6 ? 'waspada' : 'ganas');
  t.push(`${g.legs} kaki`);
  if (g.product > 0.45) t.push(`menghasilkan ${PRODUCT[g.ptype]}`);
  return t;
}

export interface Fauna { animals: Animal[]; species: Record<string, Species>; nextAnimal: number }

export function genFauna(w: World, rng: Rng, day: number): Fauna {
  const f: Fauna = { animals: [], species: {}, nextAnimal: 1 };
  const nSp = 6 + rng.int(3);
  const taken = new Set<string>();
  for (let k = 0; k < nSp; k++) {
    const g = randomGenome(rng);
    if (k === 0) { g.temper = -0.6 + rng.next() * 0.5; g.product = 0.5 + rng.next() * 0.5; } // at least one gentle, useful species
    if (k === 1) { g.temper = 0.65 + rng.next() * 0.35; g.size = 1.3 + rng.next() * 0.8; } // and one dangerous one
    const name = speciesName(rng, taken); taken.add(name);
    const sp: Species = { id: `sp${k}`, name, g, parent: null, bred: false, born: day, by: 'alam' };
    f.species[sp.id] = sp;
    let cx = 0, cy = 0, tries = 0;
    do { cx = rng.int(W); cy = rng.int(H); tries++; } while ((!walkable(w, cx, cy) || Math.hypot(cx - CX, cy - CY) < 9) && tries < 300);
    const herd = 3 + rng.int(3);
    for (let i = 0; i < herd; i++) {
      const x = clamp(cx + rng.range(-2, 2), 0, W - 1), y = clamp(cy + rng.range(-2, 2), 0, H - 1);
      if (!walkable(w, x, y)) continue;
      f.animals.push(spawn(f, sp.id, childGenome(g, g, rng, 0.05), x + 0.5, y + 0.5, rng));
    }
  }
  return f;
}

export function spawn(f: Fauna, sp: string, g: Genome, x: number, y: number, rng: Rng): Animal {
  return { id: f.nextAnimal++, sp, x, y, g, age: rng.int(800), full: 70, tame: false, tx: x, ty: y, mood: 'jalan', cd: 0, follow: 0 };
}

export const MAX_ANIMALS = 120;
export const LIFESPAN = 2400 * 9;

export interface Actor { id: number; x: number; y: number; lure?: boolean }

/** One tick of animal life. Returns events for the journal. */
export function stepFauna(
  f: Fauna, w: World, rng: Rng, tick: number, actors: Actor[], pen: { x: number; y: number; w: number; h: number } | null,
  hurt: (actorId: number, dmg: number, a: Animal) => void, traps: { i: number; power: number }[],
  home: { x: number; y: number; r: number },
): string[] {
  const events: string[] = [];
  const born: Animal[] = [];
  for (const a of f.animals) {
    a.age++;
    // being big, fast or aggressive costs energy: this is what natural selection acts on
    a.full = Math.max(0, a.full - 0.008 * (1 + Math.max(0, a.g.temper) * 1.2 + a.g.size * 0.5 + a.g.speed * 8));
    if (a.full <= 0) a.age += 15;
    if (a.cd > 0) a.cd--;
    if (a.mood === 'terjerat') continue;
    const cell = idx(Math.floor(a.x), Math.floor(a.y));
    // grazing
    if (GROUND[w.ground[cell]]?.grass && rng.chance(a.tame ? 0.03 : 0.005)) a.full = Math.min(100, a.full + 6);
    // react to the nearest person
    let near: Actor | null = null, nd = Infinity;
    for (const p of actors) { const d = Math.hypot(p.x - a.x, p.y - a.y); if (d < nd) { nd = d; near = p; } }
    let sp = a.g.speed * 0.45;
    if (a.tame) {
      if (a.follow) {
        const owner = actors.find((p) => p.id === a.follow);
        if (owner) {
          const od = Math.hypot(owner.x - a.x, owner.y - a.y);
          if (od > 5) { a.x = owner.x + (rng.next() - 0.5); a.y = owner.y + (rng.next() - 0.5); } // led on a rope
          else if (od > 1.2) { a.tx = owner.x; a.ty = owner.y; sp = Math.max(a.g.speed, 0.09); }
        }
        if (pen && inRect(pen, a.x, a.y)) a.follow = 0;
        if (!owner) a.follow = 0;
      } else if (pen) {
        if (Math.hypot(a.tx - a.x, a.ty - a.y) < 0.3 || !inRect(pen, a.tx, a.ty)) { a.tx = pen.x + 1.5 + rng.next() * (pen.w - 3); a.ty = pen.y + 1.5 + rng.next() * (pen.h - 3); }
      }
    } else if (near && near.lure && nd < 6 && a.g.temper < 0.55) {
      a.mood = 'jalan'; a.tx = near.x; a.ty = near.y; sp = a.g.speed * 0.6; // curious about the offered food
    } else if (near && nd < 3.5 + a.g.size && a.g.temper < 0.3) {
      a.mood = 'lari'; sp = a.g.speed * 1.6;
      a.tx = a.x + (a.x - near.x) * 3; a.ty = a.y + (a.y - near.y) * 3;
    } else if (near && nd < 2.2 && a.g.temper > 0.6 && a.cd === 0) {
      a.mood = 'serang'; sp = a.g.speed * 1.3; a.tx = near.x; a.ty = near.y;
      if (nd < 0.8 && a.cd === 0) {
        hurt(near.id, 3 + a.g.size * 4, a);
        a.cd = 400; a.mood = 'lari'; a.tx = a.x + (a.x - near.x) * 5; a.ty = a.y + (a.y - near.y) * 5;
      }
    } else {
      a.mood = 'jalan';
      if (Math.hypot(a.tx - a.x, a.ty - a.y) < 0.3 || rng.chance(0.004)) { a.tx = a.x + (rng.next() - 0.5) * 8; a.ty = a.y + (rng.next() - 0.5) * 8; }
    }
    // wild animals keep away from the settlement
    if (!a.tame && Math.hypot(a.tx - home.x, a.ty - home.y) < home.r) {
      const ang = Math.atan2(a.y - home.y, a.x - home.x);
      a.tx = home.x + Math.cos(ang) * (home.r + 3); a.ty = home.y + Math.sin(ang) * (home.r + 3);
    }
    a.tx = clamp(a.tx, 0.5, W - 0.5); a.ty = clamp(a.ty, 0.5, H - 0.5);
    const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy);
    if (d > 0.05) {
      const nx = a.x + (dx / d) * Math.min(sp, d), ny = a.y + (dy / d) * Math.min(sp, d);
      const penned = a.tame && !a.follow && !!pen && inRect(pen, a.x, a.y);
      const blockedByFence = (!a.tame || penned) ? fenceBetween(w, a.x, a.y, nx, ny) : false;
      if (walkable(w, Math.floor(nx), Math.floor(ny)) && !blockedByFence) { a.x = nx; a.y = ny; } else { a.tx = a.x + (rng.next() - 0.5) * 6; a.ty = a.y + (rng.next() - 0.5) * 6; }
    }
    // traps catch wild animals that walk into them
    if (!a.tame) for (const t of traps) if (t.i === idx(Math.floor(a.x), Math.floor(a.y)) && t.power * 0.25 > a.g.size && rng.chance(0.5)) { a.mood = 'terjerat'; break; }
    // reproduction
    if (a.age > 2400 && a.full > 55 && rng.chance(0.0009 * a.g.fert * (a.tame ? 0.25 : 1)) && f.animals.length + born.length < MAX_ANIMALS) {
      const mate = f.animals.find((b) => b !== a && b.sp === a.sp && b.tame === a.tame && Math.hypot(b.x - a.x, b.y - a.y) < 4);
      if (mate) {
        const g = childGenome(a.g, mate.g, rng, a.tame ? 0.05 : 0.09);
        const baby = spawn(f, a.sp, g, a.x, a.y, rng);
        baby.age = 0; baby.tame = a.tame;
        a.full -= 25;
        born.push(baby);
        const ev = speciate(f, baby, rng, tick, 'alam');
        if (ev) events.push(ev);
      }
    }
  }
  f.animals.push(...born);
  // old age
  const before = f.animals.length;
  f.animals = f.animals.filter((a) => a.age < LIFESPAN * (0.8 + a.g.size * 0.2));
  void before;
  return events;
}

/** If a newborn has drifted far from its species, it founds a new one. */
export function speciate(f: Fauna, baby: Animal, rng: Rng, tick: number, by: string): string | null {
  const sp = f.species[baby.sp];
  if (!sp || genomeDistance(baby.g, sp.g) < (by === 'alam' ? 1.1 : 0.7)) return null;
  const taken = new Set(Object.values(f.species).map((x) => x.name));
  const name = speciesName(rng, taken);
  const id = `sp${Object.keys(f.species).length}_${tick}`;
  f.species[id] = { id, name, g: { ...baby.g }, parent: sp.id, bred: by !== 'alam', born: Math.floor(tick / 2400) + 1, by };
  baby.sp = id;
  for (const a of f.animals) if (a.sp === sp.id && genomeDistance(a.g, baby.g) < 0.35) a.sp = id;
  return by === 'alam'
    ? `Spesies baru berevolusi di alam: ${name}, keturunan ${sp.name} (${traits(baby.g).join(', ')}).`
    : `Menciptakan ras baru lewat pembiakan: ${name}, dari ${sp.name} (${traits(baby.g).join(', ')}).`;
}

export const inRect = (r: { x: number; y: number; w: number; h: number }, x: number, y: number) => x > r.x + 1 && y > r.y + 1 && x < r.x + r.w - 1 && y < r.y + r.h - 1;
function fenceBetween(w: World, x0: number, y0: number, x1: number, y1: number): boolean {
  const a = idx(Math.floor(x0), Math.floor(y0)), b = idx(Math.floor(x1), Math.floor(y1));
  if (a === b) return false;
  const s = w.st[b];
  return !!(s && s.t === 'fence');
}

export function animalAt(f: Fauna, x: number, y: number, r = 0.7): Animal | null {
  let best: Animal | null = null, bd = r;
  for (const a of f.animals) { const d = Math.hypot(a.x - x, a.y - y); if (d < bd) { bd = d; best = a; } }
  return best;
}
export { inb };
