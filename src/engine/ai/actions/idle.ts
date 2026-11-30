import type { ActionDef } from '../types';
import { addNeed } from '../../npc/needs';
import { homeFacilities } from './common';

/** Fallback: wander a few metres within the current area. Keeps dots alive-looking when nothing else is worth doing. */
export const wander: ActionDef = {
  id: 'wander', label: 'Wandering', category: 'idle', priority: 0, interruptible: true, social: true, cooldown: 15,
  candidates(npc, sim) {
    for (let i = 0; i < 6; i++) {
      const x = npc.x + sim.rng.range(-6, 6), y = npc.y + sim.rng.range(-6, 6);
      if (sim.nav.walkable(x, y) && sim.nav.lineOfSight(npc.x, npc.y, x, y)) return [{ facilityId: null, buildingId: null, targetNpc: null, x, y }];
    }
    return [];
  },
  score: (npc) => 4 + npc.personality.impulsiveness * 4,
  duration: (_n, _c, sim) => 2 + sim.rng.range(0, 6),
};

/** Go home when there is nothing better to do in the evening. */
export const goHome: ActionDef = {
  id: 'goHome', label: 'Going home', category: 'idle', priority: 0, interruptible: true, social: true, cooldown: 60,
  candidates(npc, sim) {
    if (npc.homeUnitId === null) return [];
    const u = sim.state.units[npc.homeUnitId];
    if (npc.buildingId === u.buildingId) return [];
    const sofa = homeFacilities(sim, npc, 'sofa')[0] ?? homeFacilities(sim, npc, 'seat')[0];
    if (!sofa) return [];
    return [{ facilityId: null, buildingId: u.buildingId, targetNpc: null, x: sofa.x, y: sofa.y }];
  },
  score(npc, _c, sim) {
    const h = (sim.t % 1440) / 60;
    return h >= 19 || h < 6 ? 22 + npc.personality.discipline * 10 : 6;
  },
  duration: () => 5,
  perMinute(npc, _i, _s, dt) { addNeed(npc, 'fun', 0.1 * dt); },
};

export const idle: ActionDef = {
  id: 'idle', label: 'Idling', category: 'idle', priority: 0, interruptible: true, social: true,
  candidates: (npc) => [{ facilityId: null, buildingId: npc.buildingId, targetNpc: null, x: npc.x, y: npc.y }],
  score: () => 1,
  duration: () => 10,
};
