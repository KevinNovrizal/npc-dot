import { describe, expect, it } from 'vitest';
import { DAY, core, deserialize, devices, newGame, serialize, step } from '../src/sim/sim';
import { evalExpr, makeEnv, mutate, parseExpr, parseProgram, printProgram, type Program } from '../src/sim/dsl';
import { Rng } from '../src/sim/rng';
import { combine, initItems } from '../src/sim/items';

describe('IntiScript v2', () => {
  const src = [
    'ATUR penasaran = 1.4',
    'KONSEP lapar_berat = kenyang < 20 DAN buah < 2',
    'RUTIN panen = kumpul buah, simpan, tanam',
    'JIKA lapar_berat ATAU BUKAN malam MAKA panen',
    'JIKA (kayu + batu) * 2 > 10 DAN BUKAN (malam ATAU tenaga < 30) MAKA bangun',
    'JIKA selalu MAKA jelajah',
  ].join('\n');
  it('round-trips concepts, routines, params and nested expressions', () => {
    const { prog, errors } = parseProgram(src);
    expect(errors).toEqual([]);
    expect(printProgram(prog)).toBe(src);
    expect(parseProgram(printProgram(prog)).prog).toEqual(prog);
  });
  it('evaluates through invented concepts', () => {
    const { prog } = parseProgram(src);
    const vars: Record<string, number> = { kenyang: 10, buah: 1, malam: 1, kayu: 3, batu: 3, tenaga: 80 };
    const env = makeEnv(prog, (n) => vars[n] ?? 0);
    expect(evalExpr(prog.rules[0].when, env)).toBe(1);
    expect(evalExpr(prog.rules[1].when, env)).toBe(0);
    expect(evalExpr(parseExpr('(kayu + batu) * 2'), env)).toBe(12);
  });
  it('reports errors', () => {
    expect(parseProgram('JIKA kenyang < MAKA makan').errors.length).toBe(1);
    expect(parseProgram('JIKA selalu MAKA terbang').errors.length).toBe(1);
    expect(parseProgram('kumpul pohon').errors.length).toBe(1);
  });
  it('mutation always yields a program that prints and re-parses', () => {
    const rng = new Rng(9);
    let p: Program = parseProgram(src).prog;
    for (let i = 0; i < 400; i++) {
      p = mutate(p, rng, { insights: [], sequences: [['kumpul pohon', 'bangun']], vocab: ['ralumo'] }).prog;
      const back = parseProgram(printProgram(p));
      expect(back.errors).toEqual([]);
    }
  });
});

describe('alchemy', () => {
  it('derives kinds from properties and is deterministic', () => {
    const a = initItems(), b = initItems();
    const kinds = new Set<string>();
    const ids = Object.keys(a);
    for (let r = 0; r < 4; r++) for (const x of [...ids]) for (const y of ids.slice(0, 8)) { const d = combine(a, 7, x, y); if (d) { kinds.add(d.kind); if (!ids.includes(d.id)) ids.push(d.id); } }
    expect(kinds.size).toBeGreaterThanOrEqual(4);
    expect(combine(b, 7, 'kayu', 'batu')?.id).toBe(combine(initItems(), 7, 'kayu', 'batu')?.id);
  });
});

describe('simulation', () => {
  for (const seed of [1, 42, 777]) {
    it(`Inti learns, splits, merges, builds and rewrites its code (seed ${seed})`, () => {
      const s = newGame(seed);
      for (let i = 0; i < DAY * 6; i++) step(s);
      const c = core(s);
      const facts = Object.keys(c.mind.facts).length;
      const built = s.world.st.filter(Boolean).length;
      // eslint-disable-next-line no-console
      console.log(seed, { facts, structures: built, ...s.stats, v: c.mind.champion.version, devices: devices(s).length, concepts: c.mind.champion.concepts.length, routines: c.mind.champion.routines.length, k: c.kenyang | 0, t: c.tenaga | 0, items: Object.keys(s.items).length });
      expect(facts).toBeGreaterThan(20);
      expect(s.stats.splits).toBeGreaterThan(0);
      expect(s.stats.merges).toBeGreaterThan(0);
      expect(built).toBeGreaterThan(10);
      expect(s.stats.experiments).toBeGreaterThan(3);
      const back = deserialize(serialize(s))!;
      expect(back.tick).toBe(s.tick);
      for (let i = 0; i < 200; i++) step(back);
    });
  }
});
