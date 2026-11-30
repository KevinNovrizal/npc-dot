import type { Npc, Relationship } from '../types';
import { ensureRel } from './generate';

export type RelLabel = 'stranger' | 'acquaintance' | 'friend' | 'close friend' | 'rival' | 'partner' | 'household';

export function relLabel(a: Npc, otherId: number, r: Relationship | undefined): RelLabel {
  if (!r) return 'stranger';
  if (a.partnerId === otherId) return 'partner';
  if (r.conflict >= 45 && r.conflict > r.aff) return 'rival';
  if (r.aff >= 65 && r.fam >= 40) return 'close friend';
  if (r.aff >= 35 && r.fam >= 30) return 'friend';
  if (r.fam >= 15) return 'acquaintance';
  return 'stranger';
}

export function isFriend(a: Npc, id: number): boolean {
  const l = relLabel(a, id, a.rels[id]);
  return l === 'friend' || l === 'close friend' || l === 'partner';
}

export function countFriends(a: Npc): number {
  let n = 0;
  for (const k in a.rels) if (isFriend(a, +k)) n++;
  return n;
}

const clamp = (v: number) => Math.max(0, Math.min(100, v));

export interface RelDelta { fam?: number; trust?: number; aff?: number; respect?: number; conflict?: number }

/** Apply a change to A's view of B, returning the label transition. */
export function adjust(a: Npc, b: number, d: RelDelta, t: number): { before: RelLabel; after: RelLabel } {
  const r = ensureRel(a, b, t);
  const before = relLabel(a, b, r);
  if (d.fam) r.fam = clamp(r.fam + d.fam);
  if (d.trust) r.trust = clamp(r.trust + d.trust);
  if (d.aff) r.aff = clamp(r.aff + d.aff);
  if (d.respect) r.respect = clamp(r.respect + d.respect);
  if (d.conflict) r.conflict = clamp(r.conflict + d.conflict);
  r.lastMet = t;
  r.interactions++;
  return { before, after: relLabel(a, b, r) };
}

/** 0..1 personality compatibility (symmetric). */
export function compatibility(a: Npc, b: Npc): number {
  const pa = a.personality, pb = b.personality;
  let c = 1 - Math.abs(pa.extroversion - pb.extroversion) * 0.4 - Math.abs(pa.aggressiveness - pb.aggressiveness) * 0.3 - Math.abs(pa.ambition - pb.ambition) * 0.15;
  if (a.job && b.job && a.job.businessId === b.job.businessId) c += 0.1;
  if (Math.abs(a.age - b.age) < 10) c += 0.1;
  return Math.max(0, Math.min(1, c));
}

/** Slow drift: unattended relationships fade a little each day; conflict cools down. */
export function decayRelationships(a: Npc, now: number) {
  for (const k in a.rels) {
    const r = a.rels[k];
    const idle = (now - r.lastMet) / 1440;
    if (idle > 2) { r.fam = Math.max(0, r.fam - 0.4); r.aff = Math.max(0, r.aff - 0.3); }
    r.conflict = Math.max(0, r.conflict - 1.2);
    if (r.fam < 1 && r.aff < 5 && r.conflict < 1 && +k !== a.partnerId) delete a.rels[k];
  }
}
