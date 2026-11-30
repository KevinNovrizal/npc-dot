import { describe, expect, it } from 'vitest';
import { DAY, clonesOf, deserialize, newGame, roots, serialize, step } from '../src/sim/sim';
import { adopt, coin, interpret, newLex, reinforce, understanding, wordFor } from '../src/sim/social';
import { parseProgram, printProgram } from '../src/sim/dsl';
import { Rng } from '../src/sim/rng';

describe('language mechanics', () => {
  it('two lexicons start mutually unintelligible and converge through the naming game', () => {
    const r = new Rng(3);
    const a = newLex(r), b = newLex(r);
    const ms = ['air', 'api', 'batu', 'teman', 'musuh', 'makan', 'tidur', 'pergi'];
    for (const m of ms) { wordFor(a, m, r); wordFor(b, m, r); }
    const before = understanding(a, b);
    for (let k = 0; k < 400; k++) {
      const [sp, li] = r.chance(0.5) ? [a, b] : [b, a];
      const m = r.pick(ms), w = wordFor(sp, m, r);
      if (interpret(li, w) === m) { reinforce(sp, m, w); reinforce(li, m, w); } else adopt(li, m, w, 0.5);
    }
    expect(before).toBeLessThan(0.3);
    expect(understanding(a, b)).toBeGreaterThan(0.8);
    expect(coin(a, r).length).toBeGreaterThan(1);
  });
});

describe('many Inti', () => {
  for (const seed of [5, 23]) {
    it(`have different minds, talk, form relationships, pursue their own goals (seed ${seed})`, () => {
      const s = newGame(seed);
      const rs0 = roots(s);
      expect(rs0.length).toBeGreaterThanOrEqual(4);
      expect(new Set(rs0.map((r) => r.name)).size).toBe(rs0.length);
      // different personalities and different starting programs
      expect(new Set(rs0.map((r) => JSON.stringify(r.soul!.psy))).size).toBe(rs0.length);
      expect(new Set(rs0.map((r) => printProgram(r.mind.champion))).size).toBeGreaterThan(1);
      for (let i = 0; i < DAY * 12; i++) step(s);
      const rs = roots(s);
      const rels = rs.flatMap((r) => Object.values(r.soul!.rel));
      const goals = rs.reduce((n, r) => n + r.soul!.goals.length + (r.soul!.goal ? 1 : 0), 0);
      const kinds = new Set(s.log.map((l) => l.kind));
      // eslint-disable-next-line no-console
      console.log(seed, { roots: rs.length, bodies: s.agents.length, talks: s.talk.length, rels: rels.length, goals, social: s.log.filter((l) => l.kind === 'social').length, words: rs.map((r) => Object.keys(r.soul!.lex.m).length), adopted: rs.map((r) => r.soul!.lex.adopted) });
      expect(s.talk.length).toBeGreaterThan(10);
      expect(rels.length).toBeGreaterThan(4);
      expect(rels.some((r) => Math.abs(r.suka) > 0.15 || r.dendam > 0.15)).toBe(true);
      expect(goals).toBeGreaterThan(rs.length);
      expect(kinds.has('goal')).toBe(true);
      expect(rs.reduce((n, r) => n + r.soul!.lex.adopted, 0)).toBeGreaterThan(0);
      for (const r of rs) for (const c of clonesOf(s, r)) expect(c.loyal).toBeGreaterThanOrEqual(0);
      for (const a of s.agents) expect(Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.tenaga)).toBe(true);
      // planted rules always print and re-parse like any other code
      for (const a of s.agents) expect(parseProgram(printProgram(a.mind.champion)).errors).toEqual([]);
      const back = deserialize(serialize(s))!;
      expect(roots(back).length).toBe(rs.length);
      for (let i = 0; i < 300; i++) step(back);
    });
  }
});
