import type { ActionDef, Candidate } from '../types';
import { addNeed, adUtility } from '../../npc/needs';
import { facCandidate, free, homeFacilities, hour, isNight, nearestFacilities, publicUsable } from './common';
import type { SkillKey } from '../../types';
import { roleOf } from './work';

export const relax: ActionDef = {
  id: 'relax', label: 'Watching TV', category: 'leisure', priority: 0, interruptible: true, social: true, cooldown: 60,
  candidates: (npc, sim) => homeFacilities(sim, npc, 'sofa').slice(0, 1).map((f) => facCandidate(f)),
  score(npc, _c, sim) {
    const h = hour(sim);
    return adUtility(npc, { fun: 35, energy: 6 }) * (0.8 + npc.personality.laziness * 0.6 + (1 - npc.personality.extroversion) * 0.3) + (h >= 19 && h < 23 ? 6 : 0);
  },
  duration: (npc) => 45 + npc.personality.laziness * 45,
  perMinute(npc, _i, _s, dt) { addNeed(npc, 'fun', 0.75 * dt); addNeed(npc, 'energy', 0.05 * dt); },
};

export const hangOut: ActionDef = {
  id: 'hangOut', label: 'Relaxing in the park', category: 'leisure', priority: 0, interruptible: true, social: true, cooldown: 90,
  candidates(npc, sim) {
    const h = hour(sim);
    if ((h >= 21 || h < 7) && npc.homeUnitId !== null) return [];
    return nearestFacilities(sim, npc, 'bench', (f) => sim.building(f.buildingId).type === 'park', 3).map((f) => facCandidate(f));
  },
  score(npc, _c, sim) {
    const p = npc.personality;
    const h = hour(sim);
    const daylight = h >= 8 && h < 20 ? 1 : 0.3;
    return (6 + adUtility(npc, { fun: 25, social: 10, energy: 6 }) * (0.7 + p.extroversion * 0.5) + (npc.goals.some((g) => g.type === 'makeFriends') ? 8 : 0)) * daylight;
  },
  duration: (npc, _c, sim) => 30 + sim.rng.range(0, 40) + npc.personality.laziness * 20,
  perMinute(npc, _i, _s, dt) { addNeed(npc, 'fun', 0.55 * dt); addNeed(npc, 'energy', 0.06 * dt); },
};

export const walk: ActionDef = {
  id: 'walk', label: 'Taking a walk', category: 'leisure', priority: 0, interruptible: true, social: true, cooldown: 120,
  candidates(npc, sim) {
    const h = hour(sim);
    if (isNight(h)) return [];
    const spots = sim.state.facilities.filter((f) => f.type === 'walkspot' && free(f, npc.id));
    if (!spots.length) return [];
    return [facCandidate(spots[(npc.id + Math.floor(sim.t / 30)) % spots.length])];
  },
  score(npc) {
    const p = npc.personality;
    return 3 + adUtility(npc, { fun: 28 }) * (0.6 + p.discipline * 0.3 + p.risk * 0.3) + (npc.needs.energy > 50 ? 4 : -10);
  },
  duration: (_n, _c, sim) => 15 + sim.rng.range(0, 20),
  perMinute(npc, _i, _s, dt) { addNeed(npc, 'fun', 0.9 * dt); addNeed(npc, 'energy', -0.05 * dt); },
};

export const study: ActionDef = {
  id: 'study', label: 'Reading & studying', category: 'leisure', priority: 0, interruptible: true, social: false, cooldown: 180,
  candidates(npc, sim) {
    const out: Candidate[] = homeFacilities(sim, npc, 'bookshelf').map((f) => facCandidate(f));
    for (const f of nearestFacilities(sim, npc, 'bookshelf', (f) => publicUsable(sim, npc, f), 1)) out.push(facCandidate(f));
    return out;
  },
  score(npc, _c, sim) {
    const p = npc.personality;
    if (isNight(hour(sim))) return 0;
    let s = 8 + p.ambition * 22 - p.laziness * 10 + adUtility(npc, { fun: 10 });
    if (npc.goals.some((g) => g.type === 'improveSkills' || g.type === 'getPromoted' || g.type === 'findJob')) s += 16;
    return s;
  },
  duration: (npc) => 40 + npc.personality.discipline * 40,
  perMinute(npc, _i, sim, dt) {
    const role = roleOf(sim, npc);
    const key: SkillKey = role ? role.skill : npc.skills.office >= npc.skills.service ? 'office' : 'service';
    npc.skills[key] = Math.min(100, npc.skills[key] + 0.02 * dt * (0.6 + npc.personality.ambition));
    addNeed(npc, 'fun', 0.15 * dt);
  },
  describe: (_n, a) => (a.phase === 'travel' ? 'Going to read' : 'Reading & studying'),
};
