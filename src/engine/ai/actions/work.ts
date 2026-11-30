import type { ActionDef, Candidate } from '../types';
import type { Npc, Role } from '../../types';
import type { Simulation } from '../../sim';
import { addNeed } from '../../npc/needs';
import { hour, onShift } from './common';
import { adjust } from '../../npc/relationships';
import { hasMemory } from '../../npc/memory';
import { weekday } from '../../core/clock';

const isOfficeLunch = (sim: Simulation, npc: Npc) => {
  const biz = sim.business(npc.job!.businessId);
  const h = hour(sim);
  return biz.kind === 'office' && h >= 12 && h < 13;
};

export function roleOf(sim: Simulation, npc: Npc): Role | null {
  return npc.job ? sim.business(npc.job.businessId).roles[npc.job.roleId] : null;
}

export const work: ActionDef = {
  id: 'work', label: 'Working', category: 'work', priority: 2, interruptible: true, social: false,
  candidates(npc, sim) {
    const sh = onShift(sim, npc);
    if (!sh) return [];
    const { role } = sh;
    const h = hour(sim);
    const today = role.days.includes(weekday(sim.t));
    if (!today || h < role.shiftStart - 0.75 || h >= role.shiftEnd - 0.25) return [];
    if (isOfficeLunch(sim, npc)) return [];
    const f = sim.facility(role.facilityId);
    return [{ facilityId: f.id, buildingId: f.buildingId, targetNpc: null, x: f.x, y: f.y }];
  },
  score(npc, _c, sim) {
    const p = npc.personality;
    const role = roleOf(sim, npc);
    if (!role) return 0;
    let s = 95 + p.discipline * 45 - p.laziness * 25 + p.ambition * 10;
    if (hour(sim) > role.shiftStart + 0.1) s += 25; // running late → hurry
    s *= 0.75 + (npc.job!.satisfaction / 100) * 0.4;
    if (npc.needs.hunger < 12 || npc.needs.energy < 8) s *= 0.45;
    return s;
  },
  duration: () => Infinity,
  onArrive(npc, _inst, sim) {
    const role = roleOf(sim, npc);
    if (!role || !npc.job) return false;
    const h = hour(sim);
    const lateBy = h - role.shiftStart;
    const biz = sim.business(npc.job.businessId);
    const returningFromLunch = biz.kind === 'office' && h >= 13 && h < 13.5;
    if (lateBy > 0.2 && !returningFromLunch && npc.job.todayMinutes < 5) {
      npc.job.lateCount++;
      npc.job.performance = Math.max(0, npc.job.performance - 3);
      sim.emit({ type: 'late', actors: [npc.id], building: biz.buildingId, text: `${npc.name} was ${Math.round(lateBy * 60)} min late for work at ${biz.name}`, importance: 0.2 });
    }
    return true;
  },
  perMinute(npc, _inst, sim, dt) {
    const job = npc.job;
    const role = roleOf(sim, npc);
    if (!job || !role) return;
    const biz = sim.business(job.businessId);
    const p = npc.personality;
    job.todayMinutes += dt;
    job.hoursThisWeek += dt / 60;
    npc.skills[role.skill] = Math.min(100, npc.skills[role.skill] + 0.0035 * dt * (0.5 + p.ambition));
    const target = 30 + npc.skills[role.skill] * 0.35 + npc.needs.energy * 0.12 + npc.mood * 0.15 + p.discipline * 15 - npc.stress * 0.12;
    job.performance += (Math.max(0, Math.min(100, target)) - job.performance) * 0.0025 * dt;
    // office output is sold to outside clients
    if (biz.kind === 'office') {
      _inst.data.bill = (_inst.data.bill ?? 0) + ((biz.price * (0.4 + job.performance / 100)) / 60) * dt * job.level ** 0.3;
      if (_inst.data.bill >= 25) { sim.pay(sim.state.outsideAccount, biz.account, _inst.data.bill, 'client billing'); _inst.data.bill = 0; }
    }
    // coworkers: familiarity and a little social need
    if (sim.rng.chance(0.012 * dt)) {
      const mates = biz.roles.filter((r) => r.holder !== null && r.holder !== npc.id).map((r) => sim.npc(r.holder!)).filter((m) => m.action?.def === 'work' && m.action.phase === 'perform');
      if (mates.length) {
        const m = sim.rng.pick(mates);
        adjust(npc, m.id, { fam: 1.2, respect: 0.6, aff: 0.4 }, sim.t);
        adjust(m, npc.id, { fam: 1.2, respect: 0.6, aff: 0.4 }, sim.t);
        addNeed(npc, 'social', 3); addNeed(m, 'social', 3);
        sim.say(npc, sim.rng.pick(['Got a sec?', 'Nice work!', 'Busy day…', 'Coffee later?']), 3);
      }
    }
  },
  isDone(npc, _inst, sim) {
    const role = roleOf(sim, npc);
    if (!role) return true;
    const h = hour(sim);
    if (h >= role.shiftEnd || !role.days.includes(weekday(sim.t))) return true;
    return isOfficeLunch(sim, npc);
  },
  onEnd(npc, inst, sim, ok) {
    if (inst.data.bill > 0 && npc.job) sim.pay(sim.state.outsideAccount, sim.business(npc.job.businessId).account, inst.data.bill, 'client billing');
    if (ok && sim.t - inst.performStart > 60) npc.stats.shifts++;
  },
  describe(npc, a, sim) {
    const role = roleOf(sim, npc);
    const biz = npc.job ? sim.business(npc.job.businessId) : null;
    if (!role || !biz) return 'Working';
    return a.phase === 'travel' ? `Commuting to ${biz.name}` : `Working as ${role.title}`;
  },
};

function vacancies(sim: Simulation, npc: Npc) {
  const out: { bizId: number; role: Role }[] = [];
  for (const b of sim.state.businesses) for (const r of b.roles) if (r.holder === null && npc.skills[r.skill] >= r.minSkill) out.push({ bizId: b.id, role: r });
  return out;
}

export const findJob: ActionDef = {
  id: 'findJob', label: 'Looking for a job', category: 'work', priority: 0, interruptible: true, social: false, cooldown: 180,
  candidates(npc, sim) {
    if (npc.job || npc.retired || npc.student) return [];
    const h = hour(sim);
    if (h < 9 || h > 17) return [];
    const seen = new Set<number>();
    const out: Candidate[] = [];
    for (const v of vacancies(sim, npc)) {
      if (seen.has(v.bizId)) continue;
      seen.add(v.bizId);
      const biz = sim.business(v.bizId);
      if (biz.buildingId === null || !sim.isOpen(biz.buildingId)) continue;
      if ((npc.cooldowns[`apply_${biz.id}`] ?? 0) > sim.t) continue;
      const b = sim.building(biz.buildingId);
      const desk = b.facilityIds.map((id) => sim.facility(id)).find((f) => f.type === 'frontdesk');
      const pt = desk ?? b.doors[0];
      out.push({ facilityId: desk ? desk.id : null, buildingId: b.id, targetNpc: null, x: pt.x, y: pt.y, data: { biz: biz.id } });
    }
    return out;
  },
  score(npc, c, sim) {
    const p = npc.personality;
    let s = 28 + p.ambition * 30 - p.laziness * 14;
    if (sim.wallet(npc) < 500) s += 30;
    if (npc.goals.some((g) => g.type === 'findJob')) s += 25;
    if (hasMemory(npc, 'fired', (m) => m.building === sim.business(c.data!.biz).buildingId)) s -= 25;
    return s;
  },
  duration: () => 15,
  describe: (_n, a, sim) => (a.phase === 'travel' ? `Going to apply at ${sim.business(a.data.biz).name}` : `Interviewing at ${sim.business(a.data.biz).name}`),
  onEnd(npc, inst, sim, ok) {
    if (!ok || npc.job) return;
    const biz = sim.business(inst.data.biz);
    npc.cooldowns[`apply_${biz.id}`] = sim.t + 2 * 1440;
    const open = biz.roles.filter((r) => r.holder === null && npc.skills[r.skill] >= r.minSkill);
    if (!open.length) return;
    const role = open.sort((a, b) => b.wage - a.wage)[0];
    const weeklyCost = role.wage * (role.shiftEnd - role.shiftStart) * role.days.length;
    const canAfford = sim.state.accounts[biz.account].balance > weeklyCost * 1.2;
    const firedHere = hasMemory(npc, 'fired', (m) => m.building === biz.buildingId);
    const p = 0.3 + npc.skills[role.skill] / 120 + npc.skills.social / 400 + npc.personality.extroversion * 0.15 - (firedHere ? 0.35 : 0);
    if (canAfford && sim.rng.chance(Math.min(0.92, p))) {
      role.holder = npc.id;
      npc.job = { businessId: biz.id, roleId: role.id, since: sim.t, level: 1, performance: 55, satisfaction: 65, hoursThisWeek: 0, todayMinutes: 0, earnedThisWeek: 0, lateCount: 0, absentCount: 0, warnings: 0 };
      sim.state.counters.hiresToday++;
      sim.say(npc, 'I got the job!', 6);
      npc.goals = npc.goals.filter((g) => g.type !== 'findJob');
      sim.emit({ type: 'hired', actors: [npc.id], building: biz.buildingId, text: `${npc.name} was hired as ${role.title} at ${biz.name}`, importance: 0.75, mem: [[npc.id, 'hired', 0.75]] });
    } else {
      npc.stress = Math.min(100, npc.stress + 6);
      sim.emit({ type: 'rejected', actors: [npc.id], building: biz.buildingId, text: `${npc.name} applied at ${biz.name} but was turned down${canAfford ? '' : ' (not hiring)'}`, importance: 0.35, mem: [[npc.id, 'rejected', 0.35]] });
    }
  },
};
