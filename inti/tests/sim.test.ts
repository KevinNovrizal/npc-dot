import { describe, expect, it } from 'vitest';
import { DAY, core, deserialize, newGame, serialize, step } from '../src/sim/sim';
import { parseProgram, printProgram } from '../src/sim/dsl';

describe('IntiScript', () => {
  it('round-trips', () => {
    const txt = 'JIKA kenyang < 25 MAKA makan\nJIKA malam > 0 DAN kayu > 6 MAKA bangun\nJIKA selalu MAKA kumpul pohon';
    const { rules, errors } = parseProgram(txt);
    expect(errors).toEqual([]);
    expect(printProgram({ version: 1, rules, fitness: 0, runs: 0, author: 't' })).toBe(txt);
  });
  it('reports errors', () => {
    expect(parseProgram('JIKA terbang > 3 MAKA makan').errors.length).toBe(1);
    expect(parseProgram('kumpul pohon').errors.length).toBe(1);
  });
});

describe('simulation', () => {
  for (const seed of [1, 42, 777]) {
    it(`Inti learns, splits, merges, builds and rewrites its code (seed ${seed})`, () => {
      const s = newGame(seed);
      for (let i = 0; i < DAY * 5; i++) step(s);
      const c = core(s);
      const facts = Object.keys(c.mind.facts).length;
      const built = s.world.st.filter(Boolean).length;
      // eslint-disable-next-line no-console
      console.log(seed, { facts, structures: built, ...s.stats, v: c.mind.champion.version, k: c.kenyang | 0, t: c.tenaga | 0, items: Object.keys(s.items).length, rooms: s.bp.rooms.length, agents: s.agents.length });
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
