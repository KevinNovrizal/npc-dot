import type { ActionInstance, Building, Business, Facility, Npc, SimEvent, WorldState } from './types';
import { Rng } from './core/rng';
import { EventBus, type EmitSpec } from './core/events';
import { NavGrid } from './world/nav';
import { SpatialHash } from './world/spatial';
import { generateWorld } from './world/worldgen';
import { populate } from './npc/generate';
import { remember } from './npc/memory';
import { computeMood, decayNeeds } from './npc/needs';
import { decayRelationships } from './npc/relationships';
import { refreshGoals } from './npc/goals';
import { transfer } from './economy/ledger';
import { dailyEconomy, hourlyEconomy, weeklyPayroll, weeklyRentAndBills } from './economy/business';
import { greetSystem } from './systems/social';
import { sampleStats, rollDaily } from './systems/stats';
import { think, minuteAction, stepMovement, endAction } from './ai/executor';
import { dayIndex, hourOfDay, inHours, weekday, MIN_PER_DAY } from './core/clock';

export const STEP = 0.1; // game minutes per fixed step
export const WALK_SPEED = 16; // metres per game minute
export const EVENT_CAP = 400;

export interface ViewRect { x0: number; y0: number; x1: number; y1: number }

export interface SimOptions { seed?: number; population?: number; startHour?: number }

/**
 * Owns the WorldState and derived caches. Pure TypeScript: no DOM, no rendering.
 * Call step() at a fixed rate (see STEP); call advance(minutes) to run many steps.
 */
export class Simulation {
  state: WorldState;
  rng: Rng;
  nav: NavGrid;
  spatial: SpatialHash;
  bus = new EventBus();
  view: ViewRect | null = null;
  stepNo = 0;
  private lastMinute = -1;
  private lastHour = -1;
  private lastDay = -1;
  /** per-step decision budget (spreads AI cost over steps) */
  thinkBudget = 8;
  perf = { stepMs: 0, thinks: 0, thinksTotal: 0 };

  constructor(state: WorldState) {
    this.state = state;
    this.rng = new Rng(state.rngState);
    this.nav = NavGrid.fromWorld(state);
    this.spatial = new SpatialHash(state.width, state.height, 4, Math.max(1024, state.npcs.length * 2));
    if (!state.traffic || state.traffic.length !== state.width * state.height) state.traffic = new Array(state.width * state.height).fill(0);
    this.lastMinute = Math.floor(state.t);
    this.lastHour = Math.floor(state.t / 60);
    this.lastDay = dayIndex(state.t);
    this.thinkBudget = Math.max(6, Math.ceil(state.npcs.length / 12));
    this.spatial.rebuild(state.npcs);
    this.reindex();
    // memory subscriber: events → structured memories
    this.bus.on((e, spec) => {
      if (spec.mem) for (const [id, type, importance, other] of spec.mem) {
        const npc = this.state.npcs[id];
        if (npc) remember(npc, { t: e.t, type, importance, other, building: e.building ?? undefined });
      }
    });
  }

  static create(opts: SimOptions = {}): Simulation {
    const seed = opts.seed ?? 12345;
    const state = generateWorld(seed);
    const rng = new Rng(seed ^ 0x9e3779b9);
    populate(state, rng, opts.population ?? 50);
    state.rngState = rng.state;
    state.t = (opts.startHour ?? 6.5) * 60;
    const sim = new Simulation(state);
    for (const n of state.npcs) { n.thinkAt = state.t + (n.id % 10) * 0.5; refreshGoals(n, sim); }
    return sim;
  }

  get t() { return this.state.t; }
  npc(id: number): Npc { return this.state.npcs[id]; }
  facility(id: number): Facility { return this.state.facilities[id]; }
  building(id: number): Building { return this.state.buildings[id]; }
  business(id: number): Business { return this.state.businesses[id]; }
  wallet(npc: Npc): number { return this.state.accounts[npc.account].balance; }

  isOpen(buildingId: number, t = this.t): boolean {
    const b = this.state.buildings[buildingId];
    if (!b.openDays.includes(weekday(t))) return false;
    return inHours(hourOfDay(t), b.open, b.close);
  }

  /** Number of role holders physically working at their station right now. */
  staffOnDuty(businessId: number): number {
    const biz = this.state.businesses[businessId];
    let n = 0;
    for (const r of biz.roles) {
      if (r.holder === null) continue;
      const w = this.state.npcs[r.holder];
      if (w.action && w.action.def === 'work' && w.action.phase === 'perform') n++;
    }
    return n;
  }

  /** Money movement that also books NPC income/expenses and business revenue/expenses. */
  pay(fromAcc: number, toAcc: number, amount: number, reason: string): boolean {
    if (!transfer(this.state, fromAcc, toAcc, amount, reason)) return false;
    const st = this.state;
    const fn = this.accNpc[fromAcc], tn = this.accNpc[toAcc];
    if (fn !== undefined && fn >= 0) st.npcs[fn].expensesWeek += amount;
    if (tn !== undefined && tn >= 0) st.npcs[tn].incomeWeek += amount;
    const fb = this.accBiz[fromAcc], tb = this.accBiz[toAcc];
    if (fb !== undefined && fb >= 0) { st.businesses[fb].expensesToday += amount; st.businesses[fb].expensesWeek += amount; }
    if (tb !== undefined && tb >= 0) { st.businesses[tb].revenueToday += amount; st.businesses[tb].revenueWeek += amount; }
    return true;
  }

  /** account id → owner lookups (derived) */
  accNpc: number[] = [];
  accBiz: number[] = [];
  reindex() {
    this.accNpc = new Array(this.state.accounts.length).fill(-1);
    this.accBiz = new Array(this.state.accounts.length).fill(-1);
    for (const n of this.state.npcs) this.accNpc[n.account] = n.id;
    for (const b of this.state.businesses) this.accBiz[b.account] = b.id;
  }

  say(npc: Npc, text: string, minutes = 4) {
    npc.bubble = { text, until: this.t + minutes };
  }

  emit(spec: EmitSpec): SimEvent {
    const e: SimEvent = {
      id: this.state.nextEventId++, t: this.t, type: spec.type, actors: spec.actors, building: spec.building ?? null,
      text: spec.text, importance: spec.importance, data: spec.data,
    };
    const ev = this.state.events;
    ev.push(e);
    if (ev.length > EVENT_CAP) ev.splice(0, ev.length - EVENT_CAP);
    for (const a of spec.actors) {
      const n = this.state.npcs[a];
      if (!n) continue;
      n.recent.push(e.id);
      if (n.recent.length > 25) n.recent.shift();
    }
    this.bus.publish(e, spec);
    return e;
  }

  reserve(f: Facility, npcId: number): boolean {
    if (f.users.includes(npcId)) return true;
    if (f.users.length >= f.capacity) return false;
    f.users.push(npcId);
    return true;
  }
  release(f: Facility, npcId: number) {
    const i = f.users.indexOf(npcId);
    if (i >= 0) f.users.splice(i, 1);
  }

  inView(n: Npc): boolean {
    const v = this.view;
    if (!v) return true;
    return n.x >= v.x0 && n.x <= v.x1 && n.y >= v.y0 && n.y <= v.y1;
  }

  /** One fixed simulation step of STEP game minutes. */
  step() {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const st = this.state;
    st.t += STEP;
    this.stepNo++;
    const t = st.t;

    // movement every step (LOD stride for off-screen walkers)
    for (const n of st.npcs) {
      n.px = n.x; n.py = n.y;
      if (n.action && n.action.phase === 'travel') {
        const near = this.inView(n);
        if (near) stepMovement(this, n, STEP, true);
        else if ((this.stepNo + n.id) % 5 === 0) stepMovement(this, n, STEP * 5, false);
      }
    }

    // minute tier
    const minute = Math.floor(t);
    if (minute !== this.lastMinute) {
      const dt = minute - this.lastMinute > 0 && this.lastMinute >= 0 ? Math.min(5, minute - this.lastMinute) : 1;
      this.lastMinute = minute;
      this.spatial.rebuild(st.npcs);
      for (const n of st.npcs) this.minuteNpc(n, dt);
      greetSystem(this);
      const hour = Math.floor(t / 60);
      if (hour !== this.lastHour) {
        this.lastHour = hour;
        this.hourly();
      }
      const day = dayIndex(t);
      if (day !== this.lastDay) {
        this.lastDay = day;
        this.daily();
      }
    }

    // decisions (budgeted)
    let budget = this.thinkBudget;
    this.perf.thinks = 0;
    for (let k = 0; k < st.npcs.length && budget > 0; k++) {
      const n = st.npcs[(this.stepNo * 7 + k) % st.npcs.length];
      if (n.thinkAt <= t) { think(this, n); budget--; this.perf.thinks++; this.perf.thinksTotal++; }
    }
    st.rngState = this.rng.state;
    if (t0) this.perf.stepMs = this.perf.stepMs * 0.95 + (performance.now() - t0) * 0.05;
  }

  advance(minutes: number) {
    const steps = Math.round(minutes / STEP);
    for (let i = 0; i < steps; i++) this.step();
  }

  private minuteNpc(n: Npc, dt: number) {
    const a = n.action;
    const sleeping = a?.def === 'sleep' && a.phase === 'perform';
    const working = a?.def === 'work' && a.phase === 'perform';
    decayNeeds(n, dt, sleeping ? { hunger: 0.45, bladder: 0.4, energy: 0, social: 0.2, fun: 0.15, hygiene: 0.5 } : working ? { energy: 1.35, fun: 1.3, social: 0.6 } : {});
    if (a) minuteAction(this, n, a as ActionInstance, dt);
    // traffic heatmap
    const ci = Math.floor(n.y) * this.state.width + Math.floor(n.x);
    if (a && a.phase === 'travel' && ci >= 0 && ci < this.state.traffic.length) this.state.traffic[ci] += dt;
    // urgent needs trigger re-evaluation
    if (n.needs.bladder < 12 || n.needs.hunger < 10 || n.needs.energy < 6) {
      if (!a || (a.def !== 'toilet' && a.def !== 'eatHome' && a.def !== 'eatOut' && a.def !== 'sleep' && a.def !== 'coffee')) n.thinkAt = Math.min(n.thinkAt, this.t);
    }
    if (n.bubble && n.bubble.until < this.t) n.bubble = null;
    n.mood = computeMood(n);
  }

  private hourly() {
    const st = this.state;
    const h = Math.floor(hourOfDay(st.t));
    for (const n of st.npcs) {
      let ds = 0;
      const crit = n.needs.hunger < 20 || n.needs.energy < 15 || n.needs.hygiene < 15;
      if (crit) ds += 2.5;
      if (!n.job && !n.retired) ds += 1.2 * (0.5 + n.personality.ambition);
      const w = this.wallet(n);
      if (w < 100) ds += 2;
      if (n.rentArrears > 0) ds += 2.5;
      if (n.homeUnitId === null) ds += 2;
      if (n.mood > 70) ds -= 2;
      if (n.action?.def === 'sleep') ds -= 1.5;
      ds -= 0.6;
      n.stress = Math.max(0, Math.min(100, n.stress + ds));
      if (crit) n.health = Math.max(0, n.health - 0.6); else n.health = Math.min(100, n.health + 0.15);
    }
    // traffic decays
    const tr = st.traffic;
    for (let i = 0; i < tr.length; i++) if (tr[i] > 0) tr[i] *= 0.97;
    hourlyEconomy(this, h);
    sampleStats(this);
  }

  private daily() {
    const st = this.state;
    const prevDay = dayIndex(st.t) - 1;
    rollDaily(this, prevDay);
    dailyEconomy(this);
    for (const n of st.npcs) {
      decayRelationships(n, st.t);
      refreshGoals(n, this);
      if (n.job) n.job.todayMinutes = 0;
    }
    if (weekday(st.t) === 0) weeklyRentAndBills(this);
    void MIN_PER_DAY;
  }

  /** Called by the economy at Friday 18:00. */
  payroll() { weeklyPayroll(this); }

  /** Helper used by actions to finish an NPC's current action (e.g. chat target leaves). */
  stopAction(n: Npc, ok: boolean, reason: string) { endAction(this, n, ok, reason); }
}
