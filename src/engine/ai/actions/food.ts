import type { ActionDef } from '../types';
import type { Npc } from '../../types';
import type { Simulation } from '../../sim';
import { addNeed, adUtility } from '../../npc/needs';
import { facCandidate, free, hour, window } from './common';
import { isFriend } from '../../npc/relationships';

function businessOfType(sim: Simulation, kind: 'restaurant' | 'cafe' | 'grocery') {
  return sim.state.businesses.filter((b) => b.kind === kind && b.buildingId !== null);
}

/** Bonus for sitting at a table where friends are already seated. */
function friendsAtTable(sim: Simulation, npc: Npc, groupId: number): number {
  if (groupId < 0) return 0;
  let n = 0;
  for (const f of sim.state.facilities) {
    if (f.groupId !== groupId) continue;
    for (const u of f.users) if (u !== npc.id && isFriend(npc, u)) n++;
  }
  return n;
}

function seatsIn(sim: Simulation, npc: Npc, buildingId: number, k = 3) {
  const b = sim.building(buildingId);
  const seats = b.facilityIds.map((id) => sim.facility(id)).filter((f) => f.type === 'seat' && free(f, npc.id));
  // prefer seats next to friends, then random-ish spread by id
  seats.sort((a, c) => friendsAtTable(sim, npc, c.groupId) - friendsAtTable(sim, npc, a.groupId) || ((a.id * 31 + npc.id) % 7) - ((c.id * 31 + npc.id) % 7));
  return seats.slice(0, k);
}

export const eatOut: ActionDef = {
  id: 'eatOut', label: 'Dining out', category: 'social', priority: 1, interruptible: true, social: true, cooldown: 120,
  candidates(npc, sim) {
    const out = [];
    for (const biz of businessOfType(sim, 'restaurant')) {
      const bid = biz.buildingId!;
      if (!sim.isOpen(bid) || biz.inventory <= 0 || sim.staffOnDuty(biz.id) === 0) continue;
      for (const f of seatsIn(sim, npc, bid, 2)) out.push(facCandidate(f, { biz: biz.id, friends: friendsAtTable(sim, npc, f.groupId) }));
    }
    return out;
  },
  cost: (_n, c, sim) => sim.business(c.data!.biz).price,
  score(npc, c, sim) {
    const p = npc.personality;
    const h = hour(sim);
    const mealTime = Math.max(window(h, 12, 13.5), window(h, 18.5, 20.5));
    let s = adUtility(npc, { hunger: 75, social: 12, fun: 14 }, { hunger: 1.3 }) + mealTime * 16 + p.extroversion * 6 + p.impulsiveness * 6;
    s += (c.data?.friends ?? 0) * 10;
    if (npc.goals.some((g) => g.type === 'treatYourself')) s += 15;
    if (npc.needs.hunger > 70) s *= 0.3;
    return s;
  },
  duration: () => 40,
  onArrive(npc, inst, sim) {
    const biz = sim.business(inst.data.biz);
    if (biz.inventory <= 0 || sim.staffOnDuty(biz.id) === 0) return false;
    if (!sim.pay(npc.account, biz.account, biz.price, 'meal')) return false;
    biz.inventory--; biz.customersToday++;
    npc.stats.purchases++;
    inst.data.paid = 1;
    return true;
  },
  perMinute(npc, _i, _s, dt) { addNeed(npc, 'hunger', 2 * dt); addNeed(npc, 'fun', 0.35 * dt); addNeed(npc, 'social', 0.15 * dt); },
  onEnd(npc, inst, sim, ok) {
    if (!inst.data.paid) return;
    npc.stats.meals++; sim.state.counters.mealsToday++;
    const biz = sim.business(inst.data.biz);
    if (ok) {
      const great = sim.rng.chance(0.15 + npc.personality.impulsiveness * 0.1);
      sim.emit({ type: 'ate_out', actors: [npc.id], building: biz.buildingId, text: `${npc.name} had dinner at ${biz.name}`, importance: great ? 0.35 : 0.15, mem: great ? [[npc.id, 'great_meal', 0.35]] : undefined });
      const g = npc.goals.findIndex((x) => x.type === 'treatYourself');
      if (g >= 0) { npc.goals.splice(g, 1); sim.emit({ type: 'goal_completed', actors: [npc.id], text: `${npc.name} treated themself to a nice meal`, importance: 0.3, mem: [[npc.id, 'goal_completed', 0.3]] }); }
    }
  },
};

export const coffee: ActionDef = {
  id: 'coffee', label: 'Having coffee', category: 'leisure', priority: 0, interruptible: true, social: true, cooldown: 180,
  candidates(npc, sim) {
    const out = [];
    for (const biz of businessOfType(sim, 'cafe')) {
      const bid = biz.buildingId!;
      if (!sim.isOpen(bid) || biz.inventory <= 0 || sim.staffOnDuty(biz.id) === 0) continue;
      for (const f of seatsIn(sim, npc, bid, 2)) out.push(facCandidate(f, { biz: biz.id, friends: friendsAtTable(sim, npc, f.groupId) }));
    }
    return out;
  },
  cost: (_n, c, sim) => sim.business(c.data!.biz).price,
  score(npc, c, sim) {
    const h = hour(sim);
    let s = adUtility(npc, { energy: 14, fun: 16, social: 8, hunger: 12 }) + window(h, 7, 10) * 8 + npc.personality.extroversion * 5;
    s += (c.data?.friends ?? 0) * 10;
    return s;
  },
  duration: () => 25,
  onArrive(npc, inst, sim) {
    const biz = sim.business(inst.data.biz);
    if (biz.inventory <= 0 || !sim.pay(npc.account, biz.account, biz.price, 'coffee')) return false;
    biz.inventory--; biz.customersToday++; npc.stats.purchases++;
    return true;
  },
  perMinute(npc, _i, _s, dt) { addNeed(npc, 'energy', 0.5 * dt); addNeed(npc, 'fun', 0.6 * dt); addNeed(npc, 'hunger', 0.45 * dt); addNeed(npc, 'social', 0.12 * dt); },
};

function groceryQty(sim: Simulation, npc: Npc): number {
  const u = sim.state.units[npc.homeUnitId!];
  return Math.max(4, Math.min(16, u.residents.length * 6 - u.food));
}

export const buyGroceries: ActionDef = {
  id: 'buyGroceries', label: 'Grocery shopping', category: 'economic', priority: 0, interruptible: true, social: false, cooldown: 240,
  candidates(npc, sim) {
    if (npc.homeUnitId === null) return [];
    const u = sim.state.units[npc.homeUnitId];
    if (u.food >= u.residents.length * 3) return [];
    const out = [];
    for (const biz of businessOfType(sim, 'grocery')) {
      const b = sim.building(biz.buildingId!);
      if (!sim.isOpen(b.id) || biz.inventory < 4) continue;
      const shelves = b.facilityIds.map((id) => sim.facility(id)).filter((f) => f.type === 'shelf' && free(f, npc.id));
      if (shelves.length) out.push(facCandidate(shelves[(npc.id + Math.floor(sim.t)) % shelves.length], { biz: biz.id, leg: 0 }));
    }
    return out;
  },
  cost: (npc, c, sim) => Math.min(groceryQty(sim, npc), 8) * sim.business(c.data!.biz).price,
  score(npc, _c, sim) {
    const u = sim.state.units[npc.homeUnitId!];
    const shortage = Math.max(0, u.residents.length * 3 - u.food);
    let s = 14 + shortage * 6 + npc.personality.discipline * 8;
    if (u.food === 0) s += adUtility(npc, { hunger: 40 });
    return s;
  },
  duration: (_n, c) => (c.data?.leg === 1 ? 3 : 5),
  nextLeg(npc, inst, sim) {
    if (inst.data.leg !== 0) return null;
    const b = sim.building(sim.business(inst.data.biz).buildingId!);
    const tills = b.facilityIds.map((id) => sim.facility(id)).filter((f) => f.type === 'checkout' && free(f, npc.id));
    if (!tills.length) return null;
    return facCandidate(tills[npc.id % tills.length], { leg: 1 });
  },
  onArrive(npc, inst, sim) {
    if (inst.data.leg !== 1) return true;
    const biz = sim.business(inst.data.biz);
    const u = sim.state.units[npc.homeUnitId!];
    let qty = Math.min(groceryQty(sim, npc), biz.inventory);
    qty = Math.min(qty, Math.floor(sim.wallet(npc) / biz.price));
    if (qty <= 0) return false;
    if (!sim.pay(npc.account, biz.account, qty * biz.price, 'groceries')) return false;
    biz.inventory -= qty; biz.customersToday++;
    u.food += qty;
    npc.stats.purchases++;
    inst.data.bought = qty;
    // self-checkout is slower when no cashier is working
    if (sim.staffOnDuty(biz.id) === 0) inst.endAt = sim.t + 6;
    return true;
  },
  onEnd(npc, inst, sim) {
    if (inst.data.bought) sim.emit({ type: 'bought_groceries', actors: [npc.id], building: sim.business(inst.data.biz).buildingId, text: `${npc.name} bought ${inst.data.bought} groceries`, importance: 0.1 });
  },
  describe: (_n, a) => (a.data.leg === 1 ? (a.phase === 'travel' ? 'Going to checkout' : 'Paying for groceries') : a.phase === 'travel' ? 'Going grocery shopping' : 'Picking groceries'),
};
