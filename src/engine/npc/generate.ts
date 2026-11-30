import type { Npc, Personality, WorldState } from '../types';
import { Rng } from '../core/rng';
import { createAccount } from '../economy/ledger';

const FIRST_F = ['Ava', 'Mia', 'Lena', 'Sara', 'Nora', 'Iris', 'Maya', 'Ella', 'Zoe', 'Ruth', 'Dina', 'Lia', 'Nina', 'Tara', 'Vera', 'Alya', 'Hana', 'Rina', 'Sofi', 'Kira', 'Ines', 'Jade', 'Lucy', 'Mila', 'Olga', 'Putri', 'Rosa', 'Siti', 'Wulan', 'Yara'];
const FIRST_M = ['Adam', 'Ben', 'Cole', 'Dani', 'Eli', 'Finn', 'Gio', 'Hugo', 'Ivan', 'Jon', 'Kai', 'Leo', 'Max', 'Noah', 'Omar', 'Paul', 'Raka', 'Sam', 'Theo', 'Umar', 'Vico', 'Wira', 'Yusuf', 'Zane', 'Bima', 'Dimas', 'Fajar', 'Gilang', 'Rian', 'Tomi'];
const FIRST_X = ['Alex', 'Robin', 'Sky', 'Rowan', 'Quinn', 'Sage', 'River', 'Ari'];
const LAST = ['Hart', 'Wijaya', 'Lane', 'Moreno', 'Santoso', 'Park', 'Okafor', 'Novak', 'Reyes', 'Haddad', 'Lind', 'Pratama', 'Kim', 'Silva', 'Ito', 'Nair', 'Berg', 'Costa', 'Halim', 'Weber', 'Rossi', 'Tan', 'Ward', 'Fox', 'Gunawan', 'Abara', 'Stone', 'Vale'];

function color(rng: Rng): string {
  const hue = Math.floor(rng.range(0, 360));
  const sat = Math.floor(rng.range(52, 78));
  const light = Math.floor(rng.range(44, 58));
  return `hsl(${hue} ${sat}% ${light}%)`;
}

export function randomPersonality(rng: Rng): Personality {
  const discipline = rng.normal01(0.5, 0.2);
  const extroversion = rng.normal01(0.5, 0.22);
  const ambition = rng.normal01(0.5, 0.2);
  return {
    extroversion,
    ambition,
    discipline,
    laziness: Math.min(1, Math.max(0, 1 - discipline + rng.range(-0.25, 0.25))),
    generosity: rng.normal01(0.5, 0.2),
    greed: rng.normal01(0.4, 0.2),
    impulsiveness: rng.normal01(0.45, 0.22),
    aggressiveness: rng.normal01(0.3, 0.2),
    romance: rng.normal01(0.5, 0.22),
    risk: rng.normal01(0.45, 0.2),
  };
}

export function createNpc(state: WorldState, rng: Rng, opts: { age?: number; savings?: number } = {}): Npc {
  const id = state.npcs.length;
  const gRoll = rng.next();
  const gender: Npc['gender'] = gRoll < 0.48 ? 'f' : gRoll < 0.96 ? 'm' : 'x';
  const first = rng.pick(gender === 'f' ? FIRST_F : gender === 'm' ? FIRST_M : FIRST_X);
  const name = `${first} ${rng.pick(LAST)}`;
  const roll = rng.next();
  const age = opts.age ?? Math.floor(roll < 0.14 ? rng.range(66, 82) : roll < 0.24 ? rng.range(18, 23) : rng.range(23, 64));
  const student = age < 23 && rng.chance(0.8);
  const p = randomPersonality(rng);
  const account = createAccount(state, name, 'npc', 0);
  const savings = opts.savings ?? Math.round(rng.range(250, 900) + p.discipline * 900 + (age > 30 ? 400 : 0) - p.impulsiveness * 300);
  // seed money arrives from the outside economy (inheritance / prior savings)
  state.accounts[state.outsideAccount].balance -= savings;
  state.accounts[account].balance += savings;
  const skillBase = Math.min(70, (age - 18) * 0.9 + p.ambition * 25);
  const npc: Npc = {
    id, name, age, gender, color: color(rng), personality: p,
    needs: { hunger: rng.range(55, 90), energy: rng.range(60, 95), hygiene: rng.range(55, 95), bladder: rng.range(60, 100), social: rng.range(40, 90), fun: rng.range(45, 90) },
    stress: rng.range(10, 30), mood: 60, health: rng.range(75, 100),
    account, incomeWeek: 0, expensesWeek: 0, lastWeekIncome: 0, lastWeekExpenses: 0,
    job: null, retired: age >= 66, student, pension: age >= 66 ? Math.round(rng.range(260, 380)) : student ? 140 : 0,
    skills: {
      office: Math.round(Math.max(0, skillBase * rng.range(0.4, 1.3))),
      service: Math.round(Math.max(0, skillBase * rng.range(0.3, 1.1))),
      cooking: Math.round(Math.max(0, skillBase * rng.range(0.3, 1.1))),
      social: Math.round(20 + p.extroversion * 50),
    },
    homeUnitId: null, rentArrears: 0, rels: {}, partnerId: null, memories: [], goals: [],
    action: null, cooldowns: {}, thinkAt: 0,
    x: 0, y: 0, px: 0, py: 0, path: [], pathIdx: 0, buildingId: null, bubble: null, recent: [],
    stats: { meals: 0, chats: 0, shifts: 0, argues: 0, nightsSlept: 0, purchases: 0 },
  };
  state.npcs.push(npc);
  return npc;
}

export function ensureRel(a: Npc, b: number, t: number) {
  let r = a.rels[b];
  if (!r) {
    r = { fam: 0, trust: 30, aff: 10, respect: 30, conflict: 0, lastMet: t, interactions: 0 };
    a.rels[b] = r;
  }
  return r;
}

/** Populate homes and jobs. Leaves a realistic number of vacancies and unemployed residents. */
export function populate(state: WorldState, rng: Rng, count: number) {
  const units = rng.shuffle(state.units.slice());
  // decide household sizes first: everyone gets a bed if capacity allows, leaving a few vacancies
  const sizes = units.map((u) => (u.beds === 3 ? rng.int(1, 3) : rng.int(1, 2)));
  let total = sizes.reduce((a, b) => a + b, 0);
  for (let i = 0; total < count && i < units.length * 3; i++) {
    const k = i % units.length;
    if (sizes[k] < units[k].beds) { sizes[k]++; total++; }
  }
  for (let i = units.length - 1; total > count && i >= 0; i--) {
    const cut = Math.min(sizes[i], total - count);
    sizes[i] -= cut; total -= cut;
  }
  const people: Npc[] = [];
  units.forEach((u, ui) => {
    const n = sizes[ui];
    if (!n) return;
    const household: Npc[] = [];
    for (let i = 0; i < n; i++) {
      const npc = createNpc(state, rng);
      npc.homeUnitId = u.id;
      u.residents.push(npc.id);
      household.push(npc);
      people.push(npc);
    }
    u.food = rng.int(4, 12);
    // household bonds
    for (const a of household) for (const b of household) {
      if (a === b) continue;
      const r = ensureRel(a, b.id, 0);
      r.fam = 60; r.trust = 60; r.aff = 40; r.respect = 50; r.interactions = 20;
    }
    if (household.length === 2 && rng.chance(0.55) && Math.abs(household[0].age - household[1].age) < 15) {
      const [a, b] = household;
      a.partnerId = b.id; b.partnerId = a.id;
      a.rels[b.id].aff = 80; b.rels[a.id].aff = 80; a.rels[b.id].trust = 80; b.rels[a.id].trust = 80;
    }
  });
  // any overflow (if housing ran out) starts homeless
  while (people.length < count) people.push(createNpc(state, rng, { savings: Math.round(rng.range(60, 300)) }));

  // Jobs: fill ~75% of roles with best matching working-age residents
  const workers = rng.shuffle(people.filter((p) => !p.retired && !p.student));
  const roles = state.businesses.flatMap((b) => b.roles.map((r) => ({ b, r })));
  rng.shuffle(roles);
  const fill = Math.floor(roles.length * 0.88);
  let filled = 0;
  for (const { b, r } of roles) {
    if (filled >= fill) break;
    let best: Npc | null = null;
    let bestScore = -1;
    for (const w of workers) {
      if (w.job) continue;
      if (w.skills[r.skill] < r.minSkill) continue;
      const s = w.skills[r.skill] + rng.range(0, 25);
      if (s > bestScore) { bestScore = s; best = w; }
    }
    if (!best) continue;
    r.holder = best.id;
    best.job = { businessId: b.id, roleId: r.id, since: 0, level: 1, performance: 60, satisfaction: 60, hoursThisWeek: 0, todayMinutes: 0, earnedThisWeek: 0, lateCount: 0, absentCount: 0, warnings: 0 };
    filled++;
  }

  // Place everyone at home (bed spot) or in the park if homeless
  for (const p of people) {
    let x = 140, y = 85;
    if (p.homeUnitId !== null) {
      const u = state.units[p.homeUnitId];
      const beds = u.facilityIds.map((id) => state.facilities[id]).filter((f) => f.type === 'bed');
      const bed = beds[u.residents.indexOf(p.id) % beds.length];
      x = bed.x; y = bed.y;
      p.buildingId = u.buildingId;
    }
    p.x = p.px = x; p.y = p.py = y;
  }
}
