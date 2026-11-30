import { describe, expect, it } from 'vitest';
import { Rng } from '../src/engine/core/rng';
import { formatTime, hourOfDay, weekday } from '../src/engine/core/clock';
import { generateWorld } from '../src/engine/world/worldgen';
import { NavGrid, pathLength } from '../src/engine/world/nav';
import { totalMoney, transfer } from '../src/engine/economy/ledger';
import { Simulation } from '../src/engine/sim';
import { deserialize, serialize } from '../src/engine/persist/save';
import { think } from '../src/engine/ai/executor';
import { remember, MEMORY_CAP } from '../src/engine/npc/memory';

describe('core', () => {
  it('rng is deterministic and serialisable', () => {
    const a = new Rng(42), b = new Rng(42);
    const xs = Array.from({ length: 5 }, () => a.next());
    expect(xs).toEqual(Array.from({ length: 5 }, () => b.next()));
    const c = new Rng(a.state);
    expect(c.next()).toBe(a.next());
  });
  it('clock helpers', () => {
    expect(formatTime(9 * 60 + 5)).toBe('09:05');
    expect(hourOfDay(1440 + 90)).toBe(1.5);
    expect(weekday(1440 * 8)).toBe(1);
  });
});

describe('world + navigation', () => {
  const state = generateWorld(1);
  const nav = NavGrid.fromWorld(state);
  it('every facility spot is walkable and reachable from the plaza', () => {
    for (const f of state.facilities) {
      expect(nav.walkable(f.x, f.y), `facility ${f.id} ${f.type} in ${state.buildings[f.buildingId].name}`).toBe(true);
      const p = nav.findPath(84, 54, f.x, f.y);
      expect(p, `path to facility ${f.id} ${f.type} in ${state.buildings[f.buildingId].name}`).not.toBeNull();
    }
  });
  it('paths never cross blocked cells', () => {
    const p = nav.findPath(12.5, 16.5, 150, 30)!;
    let x = 12.5, y = 16.5;
    for (let i = 0; i < p.length; i += 2) {
      const steps = Math.ceil(Math.hypot(p[i] - x, p[i + 1] - y) / 0.1);
      for (let s = 0; s <= steps; s++) {
        const px = x + ((p[i] - x) * s) / steps, py = y + ((p[i + 1] - y) * s) / steps;
        expect(nav.walkable(px, py)).toBe(true);
      }
      x = p[i]; y = p[i + 1];
    }
    expect(pathLength(12.5, 16.5, p)).toBeGreaterThan(140);
  });
  it('walls block: no straight path through a house wall', () => {
    // inside house 1 bedroom to outside north of it must route via the south door
    const p = nav.findPath(4, 9, 4, 4)!;
    expect(pathLength(4, 9, p)).toBeGreaterThan(20);
  });
});

describe('economy', () => {
  it('ledger conserves money and refuses overdraft', () => {
    const s = generateWorld(2);
    const before = totalMoney(s);
    const acc = s.businesses[0].account;
    expect(transfer(s, acc, s.outsideAccount, 10, 'x')).toBe(true);
    expect(transfer(s, acc, s.outsideAccount, 1e9, 'x')).toBe(false);
    expect(totalMoney(s)).toBeCloseTo(before, 2);
  });
});

describe('memory', () => {
  it('caps memories and keeps important ones', () => {
    const sim = Simulation.create({ seed: 3, population: 5 });
    const n = sim.state.npcs[0];
    remember(n, { t: 0, type: 'evicted', importance: 1 });
    for (let i = 0; i < 100; i++) remember(n, { t: i * 2000, type: 'met', importance: 0.3, other: i % 4 === 0 ? 1 : i });
    expect(n.memories.length).toBeLessThanOrEqual(MEMORY_CAP);
    expect(n.memories.some((m) => m.type === 'evicted')).toBe(true);
  });
});

describe('brain', () => {
  it('a starving NPC with food at home chooses to eat', () => {
    const sim = Simulation.create({ seed: 4, population: 20, startHour: 12 });
    const n = sim.state.npcs.find((x) => x.homeUnitId !== null)!;
    sim.state.units[n.homeUnitId!].food = 5;
    Object.assign(n.needs, { hunger: 3, energy: 90, hygiene: 90, bladder: 95, social: 90, fun: 90 });
    n.action = null; n.cooldowns = {};
    think(sim, n);
    expect(["eatHome", "eatOut", "coffee"]).toContain((n as any).action?.def);
  });
  it('an exhausted NPC at night goes to sleep', () => {
    const sim = Simulation.create({ seed: 5, population: 20, startHour: 23 });
    const n = sim.state.npcs.find((x) => x.homeUnitId !== null)!;
    Object.assign(n.needs, { hunger: 90, energy: 10, hygiene: 90, bladder: 95, social: 90, fun: 90 });
    n.action = null;
    think(sim, n);
    expect((n as any).action?.def).toBe("sleep");
  });
});

describe('simulation soak', () => {
  const sim = Simulation.create({ seed: 7, population: 50 });
  const money0 = totalMoney(sim.state);
  sim.advance(8 * 1440);
  const st = sim.state;
  it('runs 8 days with conserved money and sane numbers', () => {
    expect(totalMoney(st)).toBeCloseTo(money0, 0);
    for (const n of st.npcs) {
      for (const v of Object.values(n.needs)) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0); }
      expect(Number.isFinite(n.x) && Number.isFinite(n.y)).toBe(true);
      expect(sim.nav.walkable(n.x, n.y)).toBe(true);
    }
  });
  it('NPCs actually lived: slept, ate, worked, socialised, got paid', () => {
    const slept = st.npcs.filter((n) => n.stats.nightsSlept >= 4).length;
    const meals = st.npcs.reduce((s, n) => s + n.stats.meals, 0);
    const shifts = st.npcs.reduce((s, n) => s + n.stats.shifts, 0);
    const chats = st.npcs.reduce((s, n) => s + n.stats.chats, 0);
    expect(slept).toBeGreaterThan(40);
    expect(meals / st.npcs.length).toBeGreaterThan(8 * 1.8);
    expect(shifts).toBeGreaterThan(60);
    expect(chats).toBeGreaterThan(50);
    expect(st.events.some((e) => e.type === 'paid')).toBe(true);
    const avgHunger = st.npcs.reduce((s, n) => s + n.needs.hunger, 0) / st.npcs.length;
    expect(avgHunger).toBeGreaterThan(30);
  });
  it('relationships and memories form', () => {
    const rels = st.npcs.reduce((s, n) => s + Object.keys(n.rels).length, 0);
    expect(rels).toBeGreaterThan(100);
    expect(st.npcs.some((n) => n.memories.length > 0)).toBe(true);
    expect(st.npcs.every((n) => n.memories.length <= MEMORY_CAP)).toBe(true);
  });
  it('save/load round-trip continues deterministically', () => {
    const json = serialize(st);
    const a = new Simulation(deserialize(json));
    const b = new Simulation(deserialize(json));
    a.advance(120); b.advance(120);
    expect(serialize(a.state)).toBe(serialize(b.state));
  });
});
