import type { ActionDef, Candidate } from '../types';
import type { Npc } from '../../types';
import type { Simulation } from '../../sim';
import { hour } from './common';

export function vacantUnits(sim: Simulation) {
  return sim.state.units.filter((u) => u.residents.length < u.beds);
}

export function moveIn(sim: Simulation, npc: Npc, unitId: number) {
  const u = sim.state.units[unitId];
  if (npc.homeUnitId !== null) {
    const old = sim.state.units[npc.homeUnitId];
    old.residents = old.residents.filter((r) => r !== npc.id);
  }
  u.residents.push(npc.id);
  npc.homeUnitId = unitId;
  npc.rentArrears = 0;
  npc.goals = npc.goals.filter((g) => g.type !== 'findHome');
}

/** Homeless NPCs with enough money rent a vacant unit (first week paid up front to the landlord). */
export const findHome: ActionDef = {
  id: 'findHome', label: 'Looking for a home', category: 'housing', priority: 1, interruptible: true, social: false, cooldown: 240,
  candidates(npc, sim) {
    if (npc.homeUnitId !== null) return [];
    const h = hour(sim);
    if (h < 8 || h > 20) return [];
    const wallet = sim.wallet(npc);
    const out: Candidate[] = [];
    for (const u of vacantUnits(sim)) {
      const share = u.rent / (u.residents.length + 1);
      if (wallet < share * 1.5) continue;
      const fridge = u.facilityIds.map((id) => sim.facility(id)).find((f) => f.type === 'fridge')!;
      out.push({ facilityId: null, buildingId: u.buildingId, targetNpc: null, x: fridge.x, y: fridge.y, data: { unit: u.id, share } });
    }
    return out.sort((a, b) => a.data!.share - b.data!.share).slice(0, 3);
  },
  cost: (_n, c) => c.data!.share,
  score: (npc) => 70 + npc.personality.discipline * 20,
  duration: () => 10,
  onEnd(npc, inst, sim, ok) {
    if (!ok) return;
    const u = sim.state.units[inst.data.unit];
    if (u.residents.length >= u.beds) return;
    const share = u.rent / (u.residents.length + 1);
    if (!sim.pay(npc.account, sim.business(sim.state.landlordBusiness).account, share, 'rent deposit')) return;
    moveIn(sim, npc, u.id);
    sim.say(npc, 'Home sweet home!', 6);
    sim.emit({ type: 'moved_in', actors: [npc.id], building: u.buildingId, text: `${npc.name} moved into ${u.name}`, importance: 0.7, mem: [[npc.id, 'moved_in', 0.7]] });
  },
};
