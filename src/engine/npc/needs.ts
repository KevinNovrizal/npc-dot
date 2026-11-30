import type { NeedKey, Needs, Npc } from '../types';

export const NEED_KEYS: NeedKey[] = ['hunger', 'energy', 'hygiene', 'bladder', 'social', 'fun'];

/** Base decay per game hour (awake, idle). */
export const DECAY: Needs = { hunger: 5.5, energy: 4.2, hygiene: 3.2, bladder: 8, social: 3, fun: 3.2 };

/** Insatisfaction curve: 0 when full, 100 when empty, quadratic so low needs dominate. */
export function insat(v: number): number {
  const d = (100 - Math.max(0, Math.min(100, v))) / 100;
  return d * d * 100;
}

/** Utility of gaining `gain` in need k (Sims-style advertisement). */
export function gainUtility(npc: Npc, k: NeedKey, gain: number): number {
  const v = npc.needs[k];
  return insat(v) - insat(v + gain);
}

export function adUtility(npc: Npc, ads: Partial<Needs>, weights: Partial<Needs> = {}): number {
  let s = 0;
  for (const k in ads) {
    const key = k as NeedKey;
    s += gainUtility(npc, key, ads[key]!) * (weights[key] ?? 1);
  }
  return s;
}

export function addNeed(npc: Npc, k: NeedKey, amount: number) {
  npc.needs[k] = Math.max(0, Math.min(100, npc.needs[k] + amount));
}

/** Per-minute decay. `mult` lets actions modify decay (sleep slows hunger, work drains energy…). */
export function decayNeeds(npc: Npc, minutes: number, mult: Partial<Needs> = {}) {
  const h = minutes / 60;
  const p = npc.personality;
  for (const k of NEED_KEYS) {
    let rate = DECAY[k];
    if (k === 'social') rate = 2.6 + p.extroversion * 4;
    if (k === 'fun') rate = 4 + p.impulsiveness * 2;
    if (k === 'energy') rate *= 0.85 + p.laziness * 0.3;
    rate *= mult[k] ?? 1;
    npc.needs[k] = Math.max(0, Math.min(100, npc.needs[k] - rate * h));
  }
}

export function lowestNeed(npc: Npc): [NeedKey, number] {
  let key: NeedKey = 'hunger', v = 101;
  for (const k of NEED_KEYS) if (npc.needs[k] < v) { v = npc.needs[k]; key = k; }
  return [key, v];
}

export function computeMood(npc: Npc): number {
  const n = npc.needs;
  const base = n.hunger * 0.2 + n.energy * 0.18 + n.hygiene * 0.12 + n.bladder * 0.1 + n.social * 0.2 + n.fun * 0.2;
  const crit = NEED_KEYS.reduce((s, k) => s + (n[k] < 15 ? 8 : 0), 0);
  return Math.max(0, Math.min(100, base + 12 - npc.stress * 0.35 - crit));
}
