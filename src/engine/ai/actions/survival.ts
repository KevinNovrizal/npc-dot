import type { ActionDef } from '../types';
import { addNeed, adUtility } from '../../npc/needs';
import { facCandidate, homeFacilities, hour, isNight, nearestFacilities, onShift, publicUsable, window } from './common';

/** Sleep in a home bed — or on a park bench when homeless. */
export const sleep: ActionDef = {
  id: 'sleep', label: 'Sleeping', category: 'survival', priority: 1, interruptible: false, social: false, cooldown: 60,
  candidates(npc, sim) {
    const beds = homeFacilities(sim, npc, 'bed');
    if (beds.length) return [facCandidate(beds[0], { bench: 0 })];
    if (npc.homeUnitId === null) return nearestFacilities(sim, npc, 'bench', () => true, 1).map((f) => facCandidate(f, { bench: 1 }));
    return [];
  },
  score(npc, c, sim) {
    const h = hour(sim);
    const night = isNight(h) ? 1.9 : h >= 20 ? 1.1 : 0.3;
    let s = adUtility(npc, { energy: 100 - npc.needs.energy }, { energy: 1.25 }) * night;
    if (isNight(h)) s += 18 + npc.personality.discipline * 22;
    const sh = onShift(sim, npc);
    if (sh && (sh.inShift || sh.startsIn < 1.2) && npc.needs.energy > 15) s *= 0.25;
    if (c.data?.bench) s *= 0.8;
    if (npc.needs.energy > 85 && !isNight(h)) return 0;
    return s;
  },
  duration: () => Infinity,
  perMinute(npc, inst, _sim, dt) {
    addNeed(npc, 'energy', ((inst.data.bench ? 7 : 13.5) / 60) * dt);
    if (!inst.data.bench) npc.stress = Math.max(0, npc.stress - 0.02 * dt);
  },
  isDone(npc, _inst, sim) {
    const h = hour(sim);
    const sh = onShift(sim, npc);
    if (sh && sh.startsIn < 1.1 && sh.startsIn > 0 && npc.needs.energy > 45) return true; // alarm clock
    if (npc.needs.energy >= 99 && !(h >= 23 || h < 5)) return true;
    if (npc.needs.energy >= 96 && h >= 6 && h < 21) return true;
    return false;
  },
  onEnd(npc, inst, sim, ok) {
    if (ok && sim.t - inst.performStart > 240) npc.stats.nightsSlept++;
  },
  describe: (_n, a) => (a.phase === 'travel' ? 'Heading to bed' : a.data.bench ? 'Sleeping on a bench' : 'Sleeping'),
};

/** Short rest on the home sofa. */
export const nap: ActionDef = {
  id: 'nap', label: 'Resting on the sofa', category: 'survival', priority: 0, interruptible: true, social: true, cooldown: 120,
  candidates: (npc, sim) => homeFacilities(sim, npc, 'sofa').slice(0, 1).map((f) => facCandidate(f)),
  score(npc, _c, sim) {
    if (isNight(hour(sim))) return 0;
    return adUtility(npc, { energy: 18, fun: 8 }) * (0.6 + npc.personality.laziness * 0.8);
  },
  duration: () => 40,
  perMinute(npc, _i, _s, dt) { addNeed(npc, 'energy', 0.45 * dt); addNeed(npc, 'fun', 0.15 * dt); },
};

export const eatHome: ActionDef = {
  id: 'eatHome', label: 'Eating at home', category: 'survival', priority: 1, interruptible: true, social: true, cooldown: 90,
  candidates(npc, sim) {
    if (npc.homeUnitId === null || sim.state.units[npc.homeUnitId].food <= 0) return [];
    return homeFacilities(sim, npc, 'seat').slice(0, 1).map((f) => facCandidate(f));
  },
  score(npc, _c, sim) {
    const h = hour(sim);
    const mealTime = Math.max(window(h, 7, 9), window(h, 12, 13.5), window(h, 18, 20));
    return adUtility(npc, { hunger: 65 }, { hunger: 1.3 }) + mealTime * 8;
  },
  duration: () => 25,
  onArrive(npc, inst, sim) {
    const u = npc.homeUnitId !== null ? sim.state.units[npc.homeUnitId] : null;
    if (!u || u.food <= 0) return false;
    u.food -= 1;
    inst.data.ate = 1;
    return true;
  },
  perMinute(npc, _i, _s, dt) { addNeed(npc, 'hunger', 2.7 * dt); },
  onEnd(npc, inst, sim, _ok) {
    if (inst.data.ate) { npc.stats.meals++; sim.state.counters.mealsToday++; }
  },
};

export const shower: ActionDef = {
  id: 'shower', label: 'Showering', category: 'survival', priority: 1, interruptible: true, social: false, cooldown: 240,
  candidates: (npc, sim) => homeFacilities(sim, npc, 'shower').map((f) => facCandidate(f)),
  score(npc, _c, sim) {
    const h = hour(sim);
    return adUtility(npc, { hygiene: 85 }, { hygiene: 1.1 }) + window(h, 6, 8.5) * 10 + npc.personality.discipline * 4;
  },
  duration: () => 12,
  perMinute(npc, _i, _s, dt) { addNeed(npc, 'hygiene', 7.5 * dt); },
};

export const toilet: ActionDef = {
  id: 'toilet', label: 'Using the toilet', category: 'survival', priority: 3, interruptible: false, social: false, cooldown: 20,
  candidates(npc, sim) {
    const out = homeFacilities(sim, npc, 'toilet').map((f) => facCandidate(f));
    for (const f of nearestFacilities(sim, npc, 'toilet', (f) => publicUsable(sim, npc, f), 2)) out.push(facCandidate(f, { public: 1 }));
    return out;
  },
  score(npc) {
    if (npc.needs.bladder > 70) return 0;
    return adUtility(npc, { bladder: 100 }, { bladder: 1.7 });
  },
  duration: () => 3,
  perMinute(npc, inst, _s, dt) {
    addNeed(npc, 'bladder', 40 * dt);
    if (inst.data.public && npc.homeUnitId === null) addNeed(npc, 'hygiene', 6 * dt); // wash up when homeless
  },
};
