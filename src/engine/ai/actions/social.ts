import type { ActionDef, Candidate } from '../types';
import type { Npc } from '../../types';
import type { Simulation } from '../../sim';
import { addNeed, adUtility } from '../../npc/needs';
import { adjust, compatibility, relLabel } from '../../npc/relationships';
import { memoryBiasToward } from '../../npc/memory';
import { ensureRel } from '../../npc/generate';
import { APOLOGY, ARGUE, FLIRT, REFUSE, greetLine, topicLine } from '../dialogue';
import { ACTION_MAP } from './registry';
import { hour } from './common';

/** Is `o` in a state where someone may start a conversation with them? */
export function available(sim: Simulation, o: Npc, requester: number): boolean {
  const a = o.action;
  if (!a) return true;
  if (a.data.chatWith !== undefined && a.data.chatWith >= 0 && a.data.chatWith !== requester) return false;
  if (a.def === 'chat') return false;
  const def = ACTION_MAP[a.def];
  return !!def && def.social && a.phase === 'perform';
}

function standNear(sim: Simulation, npc: Npc, o: Npc): [number, number] {
  const dx = npc.x - o.x, dy = npc.y - o.y;
  const d = Math.hypot(dx, dy) || 1;
  if (d < 2.2) return [npc.x, npc.y];
  for (const r of [0.9, 1.3]) {
    for (const rot of [0, 0.8, -0.8, 1.6, -1.6, 3.1]) {
      const ang = Math.atan2(dy, dx) + rot;
      const x = o.x + Math.cos(ang) * r, y = o.y + Math.sin(ang) * r;
      if (sim.nav.walkable(x, y)) return [x, y];
    }
  }
  return [o.x, o.y];
}

export const chat: ActionDef = {
  id: 'chat', label: 'Chatting', category: 'social', priority: 0, interruptible: true, social: false, cooldown: 25,
  candidates(npc, sim) {
    if (npc.needs.social > 85) return [];
    const h = hour(sim);
    const out: { c: Candidate; pref: number }[] = [];
    sim.spatial.query(npc.x, npc.y, 14, (id) => {
      if (id === npc.id) return;
      const o = sim.npc(id);
      if (Math.hypot(o.x - npc.x, o.y - npc.y) > 14) return;
      if (!available(sim, o, npc.id)) return;
      if (o.action?.def === 'sleep') return;
      // need line of sight-ish: same building or both outdoors
      if ((o.buildingId ?? -1) !== (npc.buildingId ?? -1) && Math.hypot(o.x - npc.x, o.y - npc.y) > 4) return;
      if ((h >= 23 || h < 6) && o.homeUnitId !== npc.homeUnitId) return;
      const r = npc.rels[id];
      const pref = (r ? r.aff * 0.5 + r.fam * 0.3 - r.conflict * 0.5 : 0) + memoryBiasToward(npc, id);
      const [x, y] = standNear(sim, npc, o);
      out.push({ c: { facilityId: null, buildingId: o.buildingId, targetNpc: id, x, y }, pref });
    });
    out.sort((a, b) => b.pref - a.pref);
    return out.slice(0, 3).map((o) => o.c);
  },
  score(npc, c, sim) {
    if (c.targetNpc === null) return 0;
    const p = npc.personality;
    const r = npc.rels[c.targetNpc];
    let s = adUtility(npc, { social: 40, fun: 8 }) * (0.55 + p.extroversion * 0.9);
    if (r) s += r.aff * 0.12 + Math.min(r.fam, 40) * 0.08 - r.conflict * (0.25 - p.aggressiveness * 0.2);
    else s += (p.extroversion - 0.5) * 12; // strangers: introverts hesitate
    s += memoryBiasToward(npc, c.targetNpc);
    if (npc.goals.some((g) => g.type === 'makeFriends' || g.type === 'findPartner')) s += 10;
    return s;
  },
  duration: (npc, _c, sim) => 8 + npc.personality.extroversion * 12 + sim.rng.range(0, 8),
  failIf(npc, inst, sim) {
    if (inst.targetNpc === null) return 'no partner';
    const o = sim.npc(inst.targetNpc);
    const d = Math.hypot(o.x - npc.x, o.y - npc.y);
    if (inst.phase === 'travel' && (!available(sim, o, npc.id) || d > 20)) return 'partner left';
    if (inst.phase === 'perform' && d > 3.5) return 'partner walked away';
    return null;
  },
  onArrive(npc, inst, sim) {
    const o = sim.npc(inst.targetNpc!);
    if (Math.hypot(o.x - npc.x, o.y - npc.y) > 3.5 || !available(sim, o, npc.id)) return false;
    const r = o.rels[npc.id];
    const op = o.personality;
    const accept = 0.35 + op.extroversion * 0.4 + (r ? r.aff / 200 - r.conflict / 120 : 0) + (o.needs.social < 50 ? 0.15 : 0) - (o.needs.energy < 20 ? 0.25 : 0);
    if (!sim.rng.chance(Math.max(0.05, Math.min(0.95, accept)))) {
      sim.say(o, sim.rng.pick(REFUSE), 3);
      adjust(npc, o.id, { aff: -1 }, sim.t);
      return false;
    }
    if (o.action) o.action.data.chatWith = npc.id;
    const first = !npc.rels[o.id] || npc.rels[o.id].fam < 1;
    ensureRel(npc, o.id, sim.t); ensureRel(o, npc.id, sim.t);
    if (first) {
      sim.emit({ type: 'met', actors: [npc.id, o.id], building: npc.buildingId, text: `${npc.name} met ${o.name}`, importance: 0.3, mem: [[npc.id, 'met', 0.3, o.id], [o.id, 'met', 0.3, npc.id]] });
    }
    sim.say(npc, greetLine(sim, relLabel(npc, o.id, npc.rels[o.id])), 3);
    sim.say(o, greetLine(sim, relLabel(o, npc.id, o.rels[npc.id])), 3);
    inst.data.lines = 0;
    return true;
  },
  perMinute(npc, inst, sim, dt) {
    const o = sim.npc(inst.targetNpc!);
    addNeed(npc, 'social', 2.4 * dt); addNeed(o, 'social', 2 * dt);
    addNeed(npc, 'fun', 0.4 * dt); addNeed(o, 'fun', 0.3 * dt);
    if (sim.rng.chance(0.25 * dt)) {
      const speaker = (inst.data.lines++ % 2) === 0 ? npc : o;
      sim.say(speaker, topicLine(sim, speaker, speaker === npc ? o : npc), 3);
    }
  },
  onEnd(npc, inst, sim, ok) {
    if (inst.targetNpc === null) return;
    const o = sim.npc(inst.targetNpc);
    if (o.action && o.action.data.chatWith === npc.id) o.action.data.chatWith = -1;
    if (!ok || inst.phase !== 'perform' || sim.t - inst.performStart < 3) return;
    resolveConversation(sim, npc, o);
  },
  describe: (_n, a, sim) => {
    const o = a.targetNpc !== null ? sim.npc(a.targetNpc).name.split(' ')[0] : 'someone';
    return a.phase === 'travel' ? `Walking over to ${o}` : `Talking with ${o}`;
  },
};

/** Outcome of a conversation: friendship growth, argument, apology or romance. Emits events → memories. */
export function resolveConversation(sim: Simulation, a: Npc, b: Npc) {
  const t = sim.t;
  const ra = ensureRel(a, b.id, t), rb = ensureRel(b, a.id, t);
  const compat = compatibility(a, b);
  const pa = a.personality, pb = b.personality;
  sim.state.counters.chatsToday++;
  a.stats.chats++; b.stats.chats++;
  const argueP = 0.03 + pa.aggressiveness * 0.12 + pb.aggressiveness * 0.08 + ra.conflict / 250 + (a.stress + b.stress) / 900 - compat * 0.06;
  if (sim.rng.chance(Math.max(0.01, argueP))) {
    const d = 12 + sim.rng.range(0, 12);
    adjust(a, b.id, { conflict: d, trust: -6, aff: -6, fam: 2 }, t);
    adjust(b, a.id, { conflict: d, trust: -6, aff: -6, fam: 2 }, t);
    a.stress = Math.min(100, a.stress + 8); b.stress = Math.min(100, b.stress + 8);
    a.stats.argues++; b.stats.argues++;
    sim.say(a, sim.rng.pick(ARGUE), 4); sim.say(b, sim.rng.pick(ARGUE), 4);
    sim.emit({ type: 'argued', actors: [a.id, b.id], building: a.buildingId, text: `${a.name} and ${b.name} had an argument`, importance: 0.55, mem: [[a.id, 'argued', 0.55, b.id], [b.id, 'argued', 0.55, a.id]] });
    return;
  }
  // apology if there was tension
  if (ra.conflict > 25 && pa.aggressiveness < 0.55 && sim.rng.chance(0.5)) {
    adjust(a, b.id, { conflict: -25, trust: 6 }, t);
    adjust(b, a.id, { conflict: -22, trust: 5 }, t);
    sim.say(a, sim.rng.pick(APOLOGY), 4);
    sim.emit({ type: 'made_up', actors: [a.id, b.id], building: a.buildingId, text: `${a.name} apologised to ${b.name}`, importance: 0.5, mem: [[a.id, 'made_up', 0.45, b.id], [b.id, 'made_up', 0.45, a.id]] });
  }
  const fam = 4 + pa.extroversion * 3;
  const aff = (compat - 0.45) * 11 + 2.5;
  const ta = adjust(a, b.id, { fam, aff, trust: 2, respect: 1 }, t);
  const tb = adjust(b, a.id, { fam, aff: aff * 0.9, trust: 2, respect: 1 }, t);
  for (const [x, y, tr] of [[a, b, ta], [b, a, tb]] as const) {
    if (tr.before !== 'friend' && tr.before !== 'close friend' && tr.after === 'friend') {
      sim.emit({ type: 'friends', actors: [x.id, y.id], building: x.buildingId, text: `${x.name} now considers ${y.name} a friend`, importance: 0.6, mem: [[x.id, 'friends', 0.6, y.id]] });
    }
    if (tr.before !== 'close friend' && tr.after === 'close friend') {
      sim.emit({ type: 'close_friends', actors: [x.id, y.id], building: x.buildingId, text: `${x.name} and ${y.name} are now close friends`, importance: 0.7, mem: [[x.id, 'close_friends', 0.7, y.id]] });
    }
  }
  // romance
  if (a.partnerId === null && b.partnerId === null && pa.romance > 0.45 && pb.romance > 0.45 && ra.aff >= 45 && rb.aff >= 45 && Math.abs(a.age - b.age) < 14 && compat > 0.5 && a.age < 70) {
    sim.say(a, sim.rng.pick(FLIRT), 4);
    if (sim.rng.chance(0.18 * (pa.romance + pb.romance))) {
      a.partnerId = b.id; b.partnerId = a.id;
      adjust(a, b.id, { aff: 10, trust: 10 }, t); adjust(b, a.id, { aff: 10, trust: 10 }, t);
      a.goals = a.goals.filter((g) => g.type !== 'findPartner'); b.goals = b.goals.filter((g) => g.type !== 'findPartner');
      sim.emit({ type: 'dating', actors: [a.id, b.id], building: a.buildingId, text: `${a.name} and ${b.name} started dating ♥`, importance: 0.85, mem: [[a.id, 'dating', 0.85, b.id], [b.id, 'dating', 0.85, a.id]] });
    }
  }
}
