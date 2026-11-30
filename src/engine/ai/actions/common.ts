import type { Facility, FacilityType, Npc } from '../../types';
import type { Simulation } from '../../sim';
import type { Candidate } from '../types';
import { hourOfDay } from '../../core/clock';

export const free = (f: Facility, npcId: number) => f.users.length < f.capacity || f.users.includes(npcId);

export function facCandidate(f: Facility, data?: Record<string, number>): Candidate {
  return { facilityId: f.id, buildingId: f.buildingId, targetNpc: null, x: f.x, y: f.y, data };
}

/** Facilities of a type in the NPC's home unit. */
export function homeFacilities(sim: Simulation, npc: Npc, type: FacilityType): Facility[] {
  if (npc.homeUnitId === null) return [];
  const u = sim.state.units[npc.homeUnitId];
  const out: Facility[] = [];
  for (const id of u.facilityIds) {
    const f = sim.state.facilities[id];
    if (f.type === type && free(f, npc.id)) out.push(f);
  }
  return out;
}

/** Nearest few free facilities of a type, optionally filtered. */
export function nearestFacilities(sim: Simulation, npc: Npc, type: FacilityType, filter: (f: Facility) => boolean, k = 2): Facility[] {
  const list: { f: Facility; d: number }[] = [];
  for (const f of sim.state.facilities) {
    if (f.type !== type || !free(f, npc.id) || !filter(f)) continue;
    list.push({ f, d: (f.x - npc.x) ** 2 + (f.y - npc.y) ** 2 });
  }
  list.sort((a, b) => a.d - b.d);
  return list.slice(0, k).map((x) => x.f);
}

/** Public facility usable by this NPC right now (building open; office only for its employees). */
export function publicUsable(sim: Simulation, npc: Npc, f: Facility): boolean {
  if (f.unitId !== null || f.staffOnly) return false;
  const b = sim.building(f.buildingId);
  if (b.type === 'office') return !!npc.job && sim.business(npc.job.businessId).buildingId === b.id && sim.isOpen(b.id);
  return sim.isOpen(b.id);
}

export function hour(sim: Simulation): number {
  return hourOfDay(sim.t);
}

/** Smooth bump: 1 inside [a,b], fading to 0 over `fade` hours outside (handles wrap at 24). */
export function window(h: number, a: number, b: number, fade = 1): number {
  const inside = a <= b ? h >= a && h < b : h >= a || h < b;
  if (inside) return 1;
  const dist = Math.min(Math.abs(h - a), Math.abs(h - b), Math.abs(h + 24 - a), Math.abs(h - 24 - b));
  return Math.max(0, 1 - dist / fade);
}

export function isNight(h: number) {
  return h >= 22 || h < 6;
}

/** Next shift today/tomorrow for an employed NPC: hours until it starts (negative while in shift). */
export function onShift(sim: Simulation, npc: Npc): { role: import('../../types').Role; inShift: boolean; startsIn: number } | null {
  if (!npc.job) return null;
  const role = sim.business(npc.job.businessId).roles[npc.job.roleId];
  const h = hour(sim);
  const wd = Math.floor(sim.t / 1440) % 7;
  const today = role.days.includes(wd);
  const inShift = today && h >= role.shiftStart && h < role.shiftEnd;
  let startsIn = today && h < role.shiftStart ? role.shiftStart - h : 24 - h + role.shiftStart;
  if (!role.days.includes((wd + 1) % 7) && !(today && h < role.shiftStart)) startsIn = 99;
  return { role, inShift, startsIn };
}

export function stayAt(npc: Npc, x: number, y: number): Candidate {
  return { facilityId: null, buildingId: null, targetNpc: null, x, y };
}
