import { expect, it } from 'vitest';
import { Simulation } from '../src/engine/sim';

it('500 NPCs: one game day stays within a real-time budget', () => {
  const sim = Simulation.create({ seed: 11, population: 500 });
  const t0 = performance.now();
  sim.advance(1440);
  const ms = performance.now() - t0;
  // 1440 game minutes at 30× speed = 48 s real time; require well under that
  console.log(`500 NPCs, 1 day: ${ms.toFixed(0)} ms (${(ms / 14400).toFixed(3)} ms/step)`);
  expect(ms).toBeLessThan(30000);
  for (const n of sim.state.npcs) expect(sim.nav.walkable(n.x, n.y)).toBe(true);
}, 60000);
