import type { Simulation } from '../sim';
import { adjust, relLabel } from '../npc/relationships';
import { greetLine } from '../ai/dialogue';

/**
 * Proximity greetings: walking NPCs who know each other wave when they pass.
 * Runs each game minute using the spatial hash; per-pair cooldown via relationship.lastMet.
 */
export function greetSystem(sim: Simulation) {
  const st = sim.state;
  for (const a of st.npcs) {
    if (!a.action || a.action.phase !== 'travel') continue;
    sim.spatial.query(a.x, a.y, 2.5, (id) => {
      if (id <= a.id) return;
      const b = st.npcs[id];
      if (Math.hypot(a.x - b.x, a.y - b.y) > 2.5) return;
      const ra = a.rels[id];
      if (!ra || ra.fam < 10 || sim.t - ra.lastMet < 90) return;
      const la = relLabel(a, id, ra);
      if (la === 'rival') {
        ra.lastMet = sim.t;
        sim.say(a, '…', 2);
        return;
      }
      adjust(a, id, { fam: 0.6, aff: 0.3 }, sim.t);
      adjust(b, a.id, { fam: 0.6, aff: 0.3 }, sim.t);
      sim.say(a, greetLine(sim, la), 2);
      sim.say(b, greetLine(sim, relLabel(b, a.id, b.rels[a.id])), 2);
    });
  }
}
