import type { ActionInstance, Npc } from '../types';
import type { Simulation } from '../sim';
import { WALK_SPEED } from '../sim';
import type { ActionDef, Candidate } from './types';
import { ACTIONS, ACTION_MAP } from './actions';

const INERTIA = 1.35;
const TOP_K = 3;

interface Scored { def: ActionDef; c: Candidate; score: number }

function travelPenalty(npc: Npc, c: Candidate): number {
  const d = Math.hypot(c.x - npc.x, c.y - npc.y) * 1.25;
  return (d / WALK_SPEED) * 0.9; // ~0.9 utility per walking minute
}

/** Budget penalty: spending hurts more when the wallet is thin and the NPC is thrifty. */
export function costPenalty(npc: Npc, cost: number, wallet: number): number {
  if (cost <= 0) return 0;
  const p = npc.personality;
  let thrift = 0.45 + p.greed * 0.35 + p.discipline * 0.25 - p.impulsiveness * 0.35;
  if (npc.goals.some((g) => g.type === 'saveMoney')) thrift *= 1.5;
  thrift = Math.max(0.1, thrift);
  return cost * thrift * (1 + 320 / (Math.max(0, wallet) + 40));
}

export function scoreCandidate(sim: Simulation, npc: Npc, def: ActionDef, c: Candidate, wallet: number): number {
  let s = def.score(npc, c, sim);
  if (s <= 0) return 0;
  if (def.cost) {
    const cost = def.cost(npc, c, sim);
    if (cost > wallet) return 0;
    s -= costPenalty(npc, cost, wallet);
  }
  s -= travelPenalty(npc, c);
  return s;
}

/** Utility AI decision. Respects commitment (inertia), interruption priority and cooldowns. */
export function think(sim: Simulation, npc: Npc) {
  const t = sim.t;
  const nextThink = t + 20 + ((npc.id * 13) % 25); // next periodic re-evaluation
  npc.thinkAt = nextThink;
  const wallet = sim.wallet(npc);
  const cur = npc.action;
  const curDef = cur ? ACTION_MAP[cur.def] : null;

  const scored: Scored[] = [];
  for (const def of ACTIONS) {
    const cd = npc.cooldowns[def.id];
    if (cd !== undefined && cd > t) continue;
    let cands: Candidate[];
    try { cands = def.candidates(npc, sim); } catch { cands = []; }
    for (const c of cands) {
      const s = scoreCandidate(sim, npc, def, c, wallet);
      if (s > 0) scored.push({ def, c, score: s });
    }
  }
  if (!scored.length) {
    if (!cur) npc.thinkAt = t + 5;
    return;
  }
  scored.sort((a, b) => b.score - a.score);

  // commitment: keep current action unless clearly beaten
  if (cur && curDef) {
    const best = scored[0];
    const curC: Candidate = { facilityId: cur.facilityId, buildingId: cur.buildingId, targetNpc: cur.targetNpc, x: npc.x, y: npc.y, data: cur.data };
    let curScore = 0;
    try { curScore = curDef.score(npc, curC, sim); } catch { curScore = 0; }
    const canInterrupt = curDef.interruptible || best.def.priority > curDef.priority;
    if (!canInterrupt || best.def.id === cur.def || best.score < Math.max(curScore, 1) * INERTIA) return;
    endAction(sim, npc, false, 'interrupted');
  }

  // controlled randomness: weighted pick among top K, weights ∝ score²
  const top = scored.slice(0, TOP_K).filter((s) => s.score >= scored[0].score * 0.6);
  let total = 0;
  for (const s of top) total += s.score * s.score;
  let r = sim.rng.next() * total;
  let pick = top[0];
  for (const s of top) { r -= s.score * s.score; if (r <= 0) { pick = s; break; } }
  if (startAction(sim, npc, pick.def, pick.c, pick.score) && npc.action) npc.thinkAt = nextThink;
}

export function startAction(sim: Simulation, npc: Npc, def: ActionDef, c: Candidate, score: number): boolean {
  const t = sim.t;
  if (c.facilityId !== null) {
    const f = sim.facility(c.facilityId);
    if (!sim.reserve(f, npc.id)) { npc.cooldowns[def.id] = t + 3; npc.thinkAt = t; return false; }
  }
  const inst: ActionInstance = {
    def: def.id, phase: 'travel', facilityId: c.facilityId, buildingId: c.buildingId, targetNpc: c.targetNpc,
    startedAt: t, performStart: 0, endAt: -1, score, data: { ...(c.data ?? {}) },
  };
  npc.action = inst;
  if (!routeTo(sim, npc, c.x, c.y)) {
    endAction(sim, npc, false, 'unreachable');
    npc.cooldowns[def.id] = t + 30;
    return false;
  }
  if (npc.path.length === 0) arrive(sim, npc);
  return true;
}

function routeTo(sim: Simulation, npc: Npc, x: number, y: number): boolean {
  if (Math.hypot(x - npc.x, y - npc.y) < 0.15) { npc.path = []; npc.pathIdx = 0; return true; }
  const p = sim.nav.findPath(npc.x, npc.y, x, y);
  if (!p) return false;
  npc.path = p;
  npc.pathIdx = 0;
  return true;
}

function arrive(sim: Simulation, npc: Npc) {
  const inst = npc.action!;
  const def = ACTION_MAP[inst.def];
  npc.path = []; npc.pathIdx = 0;
  // spread multiple users of one spot
  if (inst.facilityId !== null) {
    const f = sim.facility(inst.facilityId);
    const idx = f.users.indexOf(npc.id);
    if (f.capacity > 1 && idx > 0) {
      const ang = idx * 2.1;
      const ox = Math.cos(ang) * 0.55, oy = Math.sin(ang) * 0.55;
      if (sim.nav.walkable(f.x + ox, f.y + oy)) { npc.x = f.x + ox; npc.y = f.y + oy; }
    } else { npc.x = f.x; npc.y = f.y; }
    npc.buildingId = f.buildingId;
  } else {
    npc.buildingId = buildingAt(sim, npc.x, npc.y);
  }
  inst.phase = 'perform';
  inst.performStart = sim.t;
  inst.endAt = -2; // sentinel: onArrive may set its own end time
  if (def.onArrive && !def.onArrive(npc, inst, sim)) { endAction(sim, npc, false, 'refused'); return; }
  if (npc.action !== inst) return; // onArrive may have replaced the action
  const c: Candidate = { facilityId: inst.facilityId, buildingId: inst.buildingId, targetNpc: inst.targetNpc, x: npc.x, y: npc.y, data: inst.data };
  if (inst.endAt === -2) {
    const d = def.duration(npc, c, sim);
    inst.endAt = Number.isFinite(d) ? sim.t + d : -1;
  }
}

export function buildingAt(sim: Simulation, x: number, y: number): number | null {
  for (const b of sim.state.buildings) {
    const r = b.rect;
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return b.id;
  }
  return null;
}

/** Path following with light crowd separation. */
export function stepMovement(sim: Simulation, npc: Npc, dt: number, detailed: boolean) {
  let move = WALK_SPEED * dt * (0.9 + npc.personality.impulsiveness * 0.2);
  const p = npc.path;
  while (move > 0 && npc.pathIdx < p.length) {
    const tx = p[npc.pathIdx], ty = p[npc.pathIdx + 1];
    const dx = tx - npc.x, dy = ty - npc.y;
    const d = Math.hypot(dx, dy);
    if (d <= move) { npc.x = tx; npc.y = ty; npc.pathIdx += 2; move -= d; }
    else { npc.x += (dx / d) * move; npc.y += (dy / d) * move; move = 0; }
  }
  if (detailed && npc.pathIdx < p.length) {
    // separation from nearby walkers
    let sx = 0, sy = 0;
    sim.spatial.query(npc.x, npc.y, 1.2, (id) => {
      if (id === npc.id) return;
      const o = sim.state.npcs[id];
      const dx = npc.x - o.x, dy = npc.y - o.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > 0.0001 && d2 < 0.6) { const d = Math.sqrt(d2); sx += (dx / d) * (0.78 - d); sy += (dy / d) * (0.78 - d); }
    });
    if (sx || sy) {
      const k = Math.min(0.06, Math.hypot(sx, sy) * 0.15);
      const m = Math.hypot(sx, sy);
      const nx = npc.x + (sx / m) * k, ny = npc.y + (sy / m) * k;
      if (sim.nav.walkable(nx - 0.25, ny - 0.25) && sim.nav.walkable(nx + 0.25, ny + 0.25)) { npc.x = nx; npc.y = ny; }
    }
  }
  if (npc.pathIdx >= p.length && npc.action && npc.action.phase === 'travel') arrive(sim, npc);
}

/** Per-minute action update: effects, failure and completion conditions, follow-up legs. */
export function minuteAction(sim: Simulation, npc: Npc, inst: ActionInstance, dt: number) {
  const def = ACTION_MAP[inst.def];
  if (!def) { npc.action = null; return; }
  if (def.failIf) {
    const why = def.failIf(npc, inst, sim);
    if (why) { endAction(sim, npc, false, why); return; }
  }
  if (inst.phase === 'travel') {
    if (sim.t - inst.startedAt > 90) endAction(sim, npc, false, 'took too long');
    return;
  }
  if (def.perMinute) def.perMinute(npc, inst, sim, dt);
  if (npc.action !== inst) return;
  const timeUp = inst.endAt >= 0 && sim.t >= inst.endAt;
  const done = def.isDone ? def.isDone(npc, inst, sim) : false;
  if (timeUp || done) {
    const next = def.nextLeg ? def.nextLeg(npc, inst, sim) : null;
    if (next) {
      if (inst.facilityId !== null) sim.release(sim.facility(inst.facilityId), npc.id);
      if (next.facilityId !== null && !sim.reserve(sim.facility(next.facilityId), npc.id)) { endAction(sim, npc, false, 'next leg busy'); return; }
      inst.facilityId = next.facilityId; inst.buildingId = next.buildingId; inst.phase = 'travel'; inst.startedAt = sim.t;
      Object.assign(inst.data, next.data ?? {});
      if (!routeTo(sim, npc, next.x, next.y)) { endAction(sim, npc, false, 'unreachable'); return; }
      if (npc.path.length === 0) arrive(sim, npc);
      return;
    }
    endAction(sim, npc, true, 'done');
  }
}

export function endAction(sim: Simulation, npc: Npc, ok: boolean, reason: string) {
  const inst = npc.action;
  if (!inst) return;
  const def = ACTION_MAP[inst.def];
  if (inst.facilityId !== null) sim.release(sim.facility(inst.facilityId), npc.id);
  npc.action = null;
  npc.path = []; npc.pathIdx = 0;
  if (def?.onEnd) def.onEnd(npc, inst, sim, ok, reason);
  if (def?.cooldown) npc.cooldowns[def.id] = sim.t + def.cooldown;
  if (!ok && reason !== 'interrupted') npc.cooldowns[inst.def] = Math.max(npc.cooldowns[inst.def] ?? 0, sim.t + 15);
  npc.thinkAt = sim.t;
}

export function actionLabel(sim: Simulation, npc: Npc): string {
  const a = npc.action;
  if (!a) return 'Thinking…';
  const def = ACTION_MAP[a.def];
  if (!def) return a.def;
  if (def.describe) return def.describe(npc, a, sim);
  return a.phase === 'travel' ? `Going to ${def.label.toLowerCase()}` : def.label;
}
