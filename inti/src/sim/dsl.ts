import type { Rng } from './rng';

/** IntiScript — the tiny, safe language Inti writes its own behaviour in. */
export const SENSORS = ['kenyang', 'tenaga', 'kayu', 'batu', 'serat', 'buah', 'jam', 'malam', 'ilmu'] as const;
export type Sensor = (typeof SENSORS)[number];
export const SENSOR_RANGE: Record<Sensor, [number, number]> = {
  kenyang: [0, 100], tenaga: [0, 100], kayu: [0, 20], batu: [0, 20], serat: [0, 12], buah: [0, 12],
  jam: [0, 23], malam: [0, 1], ilmu: [0, 60],
};

export const ACTIONS = [
  'makan', 'tidur', 'jelajah', 'kumpul pohon', 'kumpul batu', 'kumpul serat', 'kumpul buah',
  'kumpul liat', 'kumpul kristal', 'eksperimen', 'buat', 'bangun', 'simpan', 'tanam', 'baca',
] as const;
export type ActName = (typeof ACTIONS)[number];

export type Op = '<' | '>';
export interface Cond { s: Sensor; op: Op; v: number }
export interface Rule { when: Cond[]; act: ActName }
export interface Program { version: number; rules: Rule[]; fitness: number; runs: number; author: string }

export function printCond(c: Cond): string {
  return `${c.s} ${c.op} ${c.v}`;
}
export function printRule(r: Rule): string {
  const w = r.when.length ? r.when.map(printCond).join(' DAN ') : 'selalu';
  return `JIKA ${w} MAKA ${r.act}`;
}
export function printProgram(p: Program): string {
  return p.rules.map(printRule).join('\n');
}

export function parseProgram(text: string): { rules: Rule[]; errors: string[] } {
  const rules: Rule[] = [];
  const errors: string[] = [];
  text.split('\n').forEach((raw, ln) => {
    const line = raw.trim().replace(/\s+/g, ' ');
    if (!line || line.startsWith('#') || line.startsWith('//')) return;
    const m = /^JIKA (.+) MAKA (.+)$/i.exec(line);
    if (!m) { errors.push(`baris ${ln + 1}: harus "JIKA ... MAKA ..."`); return; }
    const act = m[2].trim().toLowerCase() as ActName;
    if (!ACTIONS.includes(act)) { errors.push(`baris ${ln + 1}: aksi "${m[2]}" tidak dikenal`); return; }
    const when: Cond[] = [];
    const condText = m[1].trim();
    if (condText.toLowerCase() !== 'selalu') {
      for (const part of condText.split(/ DAN /i)) {
        const c = /^([a-z]+) ?([<>]) ?(-?\d+)$/i.exec(part.trim());
        if (!c || !(SENSORS as readonly string[]).includes(c[1].toLowerCase())) {
          errors.push(`baris ${ln + 1}: kondisi "${part}" tidak dikenal`); return;
        }
        when.push({ s: c[1].toLowerCase() as Sensor, op: c[2] as Op, v: Number(c[3]) });
      }
    }
    rules.push({ when, act });
  });
  if (rules.length > 12) errors.push('maksimal 12 aturan');
  return { rules: rules.slice(0, 12), errors };
}

export function ruleMatches(r: Rule, sense: Record<Sensor, number>): boolean {
  return r.when.every((c) => (c.op === '<' ? sense[c.s] < c.v : sense[c.s] > c.v));
}

export function sameRule(a: Rule, b: Rule): boolean {
  return printRule(a) === printRule(b);
}

const randCond = (rng: Rng): Cond => {
  const s = rng.pick(SENSORS);
  const [lo, hi] = SENSOR_RANGE[s];
  if (s === 'malam') return { s, op: rng.chance(0.5) ? '>' : '<', v: rng.chance(0.5) ? 0 : 1 };
  return { s, op: rng.chance(0.5) ? '<' : '>', v: Math.round(lo + rng.next() * (hi - lo)) };
};

export interface Insight { when: Cond[]; act: ActName }

/** Produce a candidate program from a champion. `insights` are rules distilled from experience. */
export function mutate(p: Program, rng: Rng, insights: Insight[]): { prog: Program; why: string } {
  const rules = p.rules.map((r) => ({ when: r.when.map((c) => ({ ...c })), act: r.act }));
  const ops = ['tweak', 'act', 'add', 'add', 'remove', 'swap', 'cond'];
  let why = '';
  for (let attempt = 0; attempt < 6 && !why; attempt++) {
    const op = rng.pick(ops);
    if (op === 'tweak' && rules.length) {
      const r = rng.pick(rules);
      if (!r.when.length) continue;
      const c = rng.pick(r.when);
      const [lo, hi] = SENSOR_RANGE[c.s];
      const step = Math.max(1, Math.round((hi - lo) * (0.05 + rng.next() * 0.12)));
      c.v = Math.max(lo, Math.min(hi, c.v + (rng.chance(0.5) ? step : -step)));
      why = `mengubah angka: ${printRule(r)}`;
    } else if (op === 'act' && rules.length) {
      const r = rng.pick(rules);
      r.act = rng.pick(ACTIONS);
      why = `mengganti aksi: ${printRule(r)}`;
    } else if (op === 'add' && rules.length < 10) {
      let r: Rule;
      if (insights.length && rng.chance(0.7)) {
        const ins = rng.pick(insights);
        r = { when: ins.when.map((c) => ({ ...c })), act: ins.act };
        if (rules.some((x) => sameRule(x, r))) continue;
        why = `menulis aturan dari pengalaman: ${printRule(r)}`;
      } else {
        r = { when: [randCond(rng)], act: rng.pick(ACTIONS) };
        if (rng.chance(0.3)) r.when.push(randCond(rng));
        why = `mencoba ide baru: ${printRule(r)}`;
      }
      rules.splice(rng.int(rules.length + 1), 0, r);
    } else if (op === 'remove' && rules.length > 1) {
      const i = rng.int(rules.length);
      why = `menghapus aturan: ${printRule(rules[i])}`;
      rules.splice(i, 1);
    } else if (op === 'swap' && rules.length > 1) {
      const i = rng.int(rules.length - 1);
      [rules[i], rules[i + 1]] = [rules[i + 1], rules[i]];
      why = `menukar urutan: ${rules[i].act} ↔ ${rules[i + 1].act}`;
    } else if (op === 'cond' && rules.length) {
      const r = rng.pick(rules);
      if (r.when.length >= 3) continue;
      r.when.push(randCond(rng));
      why = `menambah syarat: ${printRule(r)}`;
    }
  }
  if (!why) why = 'tanpa perubahan';
  return { prog: { version: p.version, rules, fitness: 0, runs: 0, author: 'Inti' }, why };
}
