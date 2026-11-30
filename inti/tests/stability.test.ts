import { expect, it } from 'vitest';
import { DAY, newGame, step, split, recall } from '../src/sim/sim';

// Regression: an empty move path once turned an agent's position into NaN, which crashed the renderer.
it('agents and animals keep finite positions under manual split/merge', () => {
  for (const seed of [11, 3, 7]) {
    const s = newGame(seed * 31337);
    let r = seed;
    const rnd = () => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r / 0x7fffffff; };
    for (let i = 0; i < DAY * 4; i++) {
      step(s);
      if (rnd() < 0.002) split(s, true);
      if (rnd() < 0.0007) recall(s);
      if (i % 25) continue;
      for (const a of s.agents) expect(Number.isFinite(a.x) && Number.isFinite(a.y)).toBe(true);
      for (const a of s.fauna.animals) expect(Number.isFinite(a.x) && Number.isFinite(a.y)).toBe(true);
    }
  }
}, 120000);
