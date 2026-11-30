import { describe, expect, it } from 'vitest';
import { DAY, newGame, serialize, deserialize, step } from '../src/sim/sim';
import { popOf } from '../src/sim/civ';
import { POWERS, applyPower } from '../src/sim/powers';
import { CX, CY } from '../src/sim/world';

describe('god-sim world', () => {
  for (const seed of [1, 42, 777]) {
    it(`peoples rise, invent, and history is written (seed ${seed})`, () => {
      const s = newGame(seed);
      for (let i = 0; i < DAY * 36; i++) step(s);
      const alive = s.civ.tribes.filter((t) => t.alive);
      const kinds: Record<string, number> = {};
      for (const h of s.hist) kinds[h.kind] = (kinds[h.kind] ?? 0) + 1;
      console.log(seed, alive.map((t) => `${t.name}${t.kingdom ? '*' : ''}:${Math.round(popOf(s.civ, t.id))}/${s.civ.villages.filter((v) => v.tribe === t.id).length}v inv${t.stats.inventions} law${t.best.v} war${t.wars.length}`).join(' '), JSON.stringify(kinds));
      expect(s.civ.tribes.length).toBeGreaterThanOrEqual(3);
      expect(s.civ.villages.length).toBeGreaterThanOrEqual(3);
      expect(s.hist.length).toBeGreaterThan(15);
      expect(Object.values(s.items).some((d) => d.by)).toBe(true);
      for (const v of s.civ.villages) expect(Number.isFinite(v.pop) && Number.isFinite(v.food)).toBe(true);
      const back = deserialize(serialize(s))!;
      expect(back.civ.villages.length).toBe(s.civ.villages.length);
    }, 120000);
  }
  it('every god power works anywhere without breaking the world', () => {
    const s = newGame(5);
    for (let i = 0; i < DAY * 8; i++) step(s);
    for (const p of POWERS) for (const [dx, dy] of [[0, 0], [20, 10], [-30, -20], [60, 40]]) applyPower(s, p.id, CX + dx, CY + dy, 2);
    for (let i = 0; i < DAY * 3; i++) step(s);
    for (const a of s.agents) expect(Number.isFinite(a.x) && Number.isFinite(a.y)).toBe(true);
    expect(s.hist.length).toBeGreaterThan(5);
  }, 120000);
});
