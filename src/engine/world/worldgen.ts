import type { Business, BusinessKind, HomeUnit, Role, SkillKey, WorldState } from '../types';
import { BuildingBuilder, newGroup, resetGroups } from './builder';
import { createAccount } from '../economy/ledger';

export const WORLD_W = 176;
export const WORLD_H = 116;
export const SAVE_VERSION = 1;

const FLOOR = {
  bedroom: '#efe6d8', bath: '#dfe9ef', living: '#f4eee3', corridor: '#ebe8e2', office: '#e6ebf0', break: '#efe9df',
  shop: '#e4f0ea', storage: '#e4e1da', dining: '#f6eadf', kitchen: '#e9e6df', cafe: '#f3e6da', park: '#dcebd6', parkPath: '#ece6d6',
};

function emptyState(seed: number): WorldState {
  return {
    version: SAVE_VERSION, seed, rngState: seed >>> 0, t: 0, width: WORLD_W, height: WORLD_H,
    buildings: [], facilities: [], units: [], businesses: [], accounts: [], npcs: [], events: [], nextEventId: 1,
    stats: [], daily: [], counters: { chatsToday: 0, transactionsToday: 0, moneyFlowToday: 0, mealsToday: 0, hiresToday: 0, firesToday: 0 },
    traffic: [], outsideAccount: 0, landlordBusiness: 0,
  };
}

function addBusiness(state: WorldState, kind: BusinessKind, name: string, buildingId: number | null, capital: number, opts: Partial<Business> = {}): Business {
  const b: Business = {
    id: state.businesses.length, name, kind, buildingId, account: createAccount(state, name, 'business', 0),
    roles: [], inventory: 0, inventoryMax: 0, price: 0, unitCost: 0, overheadPerWeek: 0,
    revenueToday: 0, expensesToday: 0, revenueWeek: 0, expensesWeek: 0, customersToday: 0, history: [], missedPayroll: 0, ...opts,
  };
  // starting capital comes from the outside economy (investors) via the ledger
  state.accounts[state.outsideAccount].balance -= capital;
  state.accounts[b.account].balance += capital;
  state.businesses.push(b);
  if (buildingId !== null) state.buildings[buildingId].businessId = b.id;
  return b;
}

function addRole(b: Business, title: string, skill: SkillKey, wage: number, start: number, end: number, days: number[], facilityId: number, minSkill = 0): Role {
  const r: Role = { id: b.roles.length, title, skill, wage, shiftStart: start, shiftEnd: end, days, facilityId, holder: null, minSkill };
  b.roles.push(r);
  return r;
}

/** 18×14 house: bedroom (3 beds), bathroom, open kitchen/living. Door on the south wall. */
function buildHouse(state: WorldState, idx: number, x: number, y: number) {
  const bb = new BuildingBuilder(state, 'house', `House ${idx + 1}`, x, y, 18, 14);
  const u = bb.unit(`House ${idx + 1}`, 0, 0, 18, 14, 3, 300);
  bb.room('Bedroom', 1, 1, 9, 5, FLOOR.bedroom);
  bb.room('Bathroom', 11, 1, 6, 5, FLOOR.bath);
  bb.room('Living', 1, 7, 16, 6, FLOOR.living);
  bb.border(0, 0, 18, 14, [{ side: 's', from: 8, to: 9 }]);
  bb.wall(10, 0, 10, 6);
  bb.wall(0, 6, 17, 6, [[6, 7], [13, 14]]);
  for (const bx of [1, 4, 7]) {
    bb.furn('bed', bx, 1, 2, 3);
    bb.fac('bed', bx + 1, 4, { unit: u });
  }
  bb.furn('rug', 2, 4, 6, 1, false);
  bb.furn('shower', 15, 1, 2, 2); bb.fac('shower', 14, 2, { unit: u });
  bb.furn('toilet', 16, 4, 1, 1); bb.fac('toilet', 15, 4, { unit: u });
  bb.furn('sink', 11, 1, 2, 1);
  bb.furn('counter', 1, 7, 4, 1);
  bb.furn('fridge', 5, 7, 1, 1); bb.fac('fridge', 5, 8, { unit: u });
  bb.furn('table', 3, 10, 3, 2);
  const g = newGroup();
  for (const [sx, sy] of [[2, 10], [2, 11], [6, 10], [6, 11]]) bb.fac('seat', sx, sy, { unit: u, group: g });
  bb.furn('sofa', 12, 9, 4, 1); bb.fac('sofa', 13, 10, { unit: u, capacity: 1 }); bb.fac('sofa', 14, 10, { unit: u, capacity: 1 });
  bb.furn('tv', 12, 12, 4, 1);
  bb.furn('bookshelf', 16, 7, 1, 2); bb.fac('bookshelf', 15, 7, { unit: u });
  bb.furn('plant', 1, 12, 1, 1, false);
}

/** 12×10 apartment unit template (door on its south wall, or north when flipped). */
function buildAptUnit(bb: BuildingBuilder, name: string, lx: number, ly: number): HomeUnit {
  const u = bb.unit(name, lx, ly, 12, 10, 2, 190);
  const X = (v: number) => lx + v, Y = (v: number) => ly + v;
  bb.room('Bedroom', X(1), Y(1), 5, 4, FLOOR.bedroom);
  bb.room('Bathroom', X(7), Y(1), 4, 4, FLOOR.bath);
  bb.room('Living', X(1), Y(6), 10, 3, FLOOR.living);
  bb.border(X(0), Y(0), 12, 10, [{ side: 's', from: X(5), to: X(6) }], false);
  bb.wall(X(6), Y(0), X(6), Y(5));
  bb.wall(X(0), Y(5), X(11), Y(5), [[X(2), X(3)], [X(8), X(9)]]);
  bb.furn('bed', X(1), Y(1), 2, 2); bb.fac('bed', X(1), Y(3), { unit: u });
  bb.furn('bed', X(4), Y(1), 2, 2); bb.fac('bed', X(5), Y(3), { unit: u });
  bb.furn('shower', X(9), Y(1), 2, 2); bb.fac('shower', X(8), Y(2), { unit: u });
  bb.furn('toilet', X(10), Y(4), 1, 1); bb.fac('toilet', X(10), Y(3), { unit: u });
  bb.furn('fridge', X(1), Y(6), 1, 1); bb.fac('fridge', X(2), Y(6), { unit: u });
  bb.furn('counter', X(1), Y(7), 1, 2);
  bb.furn('table', X(4), Y(7), 2, 1);
  const g = newGroup();
  bb.fac('seat', X(3), Y(7), { unit: u, group: g }); bb.fac('seat', X(6), Y(7), { unit: u, group: g });
  bb.furn('sofa', X(9), Y(8), 2, 1); bb.fac('sofa', X(9), Y(7), { unit: u }); bb.fac('sofa', X(10), Y(7), { unit: u });
  return u;
}

function buildApartments(state: WorldState, name: string, x: number, y: number, startNo: number) {
  const bb = new BuildingBuilder(state, 'apartment', name, x, y, 45, 23);
  bb.room('Corridor', 1, 10, 43, 3, FLOOR.corridor);
  let no = startNo;
  for (const ux of [0, 11, 22, 33]) buildAptUnit(bb, `${name} #${no++}`, ux, 0);
  bb.withFlip(13, 10, () => {
    for (const ux of [0, 11, 22, 33]) buildAptUnit(bb, `${name} #${no++}`, ux, 13);
  });
  bb.wall(0, 9, 0, 13, [[10, 12]]);
  bb.wall(44, 9, 44, 13, [[10, 12]]);
  bb.b.doors.push({ x: x - 0.5, y: y + 11.5 }, { x: x + 45.5, y: y + 11.5 });
  bb.furn('plant', 1, 10, 1, 1, false);
  bb.furn('plant', 43, 12, 1, 1, false);
}

export function generateWorld(seed: number): WorldState {
  resetGroups();
  const state = emptyState(seed);
  state.outsideAccount = createAccount(state, 'Outside Economy', 'outside', 0);

  // ── Homes ──
  let h = 0;
  for (const y of [6, 30]) for (const x of [2, 21, 40, 59]) buildHouse(state, h++, x, y);
  buildApartments(state, 'Linden Court', 4, 62, 1);
  buildApartments(state, 'Birch Court', 4, 88, 1);

  // ── Office (42×28) ──
  {
    const bb = new BuildingBuilder(state, 'office', 'Northgate Consulting', 92, 4, 42, 28);
    bb.hours(8, 18, [0, 1, 2, 3, 4]);
    bb.room('Open office', 1, 1, 29, 26, FLOOR.office);
    bb.room('Break room', 31, 1, 10, 13, FLOOR.break);
    bb.room('Restrooms', 31, 15, 10, 12, FLOOR.bath);
    bb.border(0, 0, 42, 28, [{ side: 's', from: 20, to: 22 }]);
    bb.wall(30, 0, 30, 27, [[5, 6], [20, 21]]);
    bb.wall(30, 14, 41, 14);
    const biz = addBusiness(state, 'office', 'Northgate Consulting', bb.b.id, 9000, { overheadPerWeek: 900, price: 34 });
    let n = 0;
    for (const dy of [3, 8, 13, 18]) for (const dx of [3, 8, 13, 18, 23]) {
      bb.furn('desk', dx, dy, 3, 1);
      const f = bb.fac('desk', dx + 1, dy + 1, { staff: true });
      const senior = n < 4;
      addRole(biz, senior ? 'Senior Analyst' : 'Analyst', 'office', senior ? 30 : 22, 9, 17, [0, 1, 2, 3, 4], f.id, senior ? 45 : 10);
      n++;
    }
    bb.furn('counter', 39, 1, 2, 4);
    bb.fac('counter', 38, 2, { capacity: 2 });
    for (const ty of [4, 9]) {
      bb.furn('table', 33, ty, 2, 2);
      const g = newGroup();
      for (const [sx, sy] of [[32, ty], [32, ty + 1], [35, ty], [35, ty + 1]]) bb.fac('seat', sx, sy, { group: g });
    }
    for (const ty of [16, 19, 22, 25]) { bb.furn('toilet', 40, ty, 1, 1); bb.fac('toilet', 39, ty); }
    bb.furn('sink', 32, 16, 1, 3);
    bb.furn('desk', 17, 24, 3, 1);
    bb.fac('frontdesk', 18, 25, { capacity: 3 });
    bb.furn('plant', 1, 1, 1, 1, false); bb.furn('plant', 28, 1, 1, 1, false); bb.furn('plant', 1, 25, 1, 1, false);
    state.buildings[bb.b.id].capacity = 60;
  }

  // ── Cafe (18×14) ──
  {
    const bb = new BuildingBuilder(state, 'cafe', 'Corner Cafe', 140, 4, 18, 14);
    bb.hours(7, 20);
    bb.room('Cafe', 1, 1, 16, 12, FLOOR.cafe);
    bb.border(0, 0, 18, 14, [{ side: 's', from: 8, to: 9 }]);
    const biz = addBusiness(state, 'cafe', 'Corner Cafe', bb.b.id, 2500, { price: 6, unitCost: 1.2, inventory: 120, inventoryMax: 160, overheadPerWeek: 250 });
    bb.furn('counter', 2, 2, 6, 1);
    const reg = bb.fac('register', 4, 1, { staff: true, capacity: 2 });
    bb.fac('counter', 5, 3, { capacity: 3 });
    addRole(biz, 'Barista', 'service', 14, 7, 14, [0, 1, 2, 3, 4, 5, 6], reg.id);
    addRole(biz, 'Barista', 'service', 14, 13, 20, [0, 1, 2, 3, 4, 5, 6], reg.id);
    for (const [tx, ty] of [[11, 3], [11, 8], [3, 8]]) {
      bb.furn('table', tx, ty, 2, 2);
      const g = newGroup();
      for (const [sx, sy] of [[tx - 1, ty], [tx - 1, ty + 1], [tx + 2, ty], [tx + 2, ty + 1]]) bb.fac('seat', sx, sy, { group: g });
    }
    bb.furn('bookshelf', 16, 1, 1, 3); bb.fac('bookshelf', 15, 2);
    bb.furn('toilet', 16, 11, 1, 1); bb.fac('toilet', 15, 11);
    bb.furn('plant', 1, 12, 1, 1, false);
    state.buildings[bb.b.id].capacity = 24;
  }

  // ── Restaurant (24×18) ──
  {
    const bb = new BuildingBuilder(state, 'restaurant', 'Linden Bistro', 140, 24, 24, 18);
    bb.hours(11, 22);
    bb.room('Kitchen', 1, 1, 22, 5, FLOOR.kitchen);
    bb.room('Dining', 1, 7, 22, 10, FLOOR.dining);
    bb.border(0, 0, 24, 18, [{ side: 's', from: 10, to: 12 }]);
    bb.wall(0, 6, 23, 6, [[18, 19]]);
    const biz = addBusiness(state, 'restaurant', 'Linden Bistro', bb.b.id, 4000, { price: 18, unitCost: 5, inventory: 80, inventoryMax: 120, overheadPerWeek: 300 });
    bb.furn('stove', 2, 1, 3, 1); const s1 = bb.fac('stove', 3, 2, { staff: true, capacity: 2 });
    bb.furn('stove', 8, 1, 3, 1); const s2 = bb.fac('stove', 9, 2, { staff: true, capacity: 2 });
    bb.furn('counter', 14, 1, 8, 1);
    bb.furn('counter', 2, 4, 10, 1);
    addRole(biz, 'Cook', 'cooking', 15, 11, 17, [0, 1, 2, 3, 4, 5, 6], s1.id);
    addRole(biz, 'Cook', 'cooking', 15, 16, 22, [0, 1, 2, 3, 4, 5, 6], s2.id);
        for (const [tx, ty] of [[4, 8], [10, 8], [16, 8], [4, 12], [16, 12]]) {
      bb.furn('table', tx, ty, 2, 2);
      const g = newGroup();
      for (const [sx, sy] of [[tx - 1, ty], [tx - 1, ty + 1], [tx + 2, ty], [tx + 2, ty + 1]]) bb.fac('seat', sx, sy, { group: g });
    }
    bb.furn('toilet', 22, 15, 1, 1); bb.fac('toilet', 21, 15);
    bb.furn('plant', 22, 7, 1, 1, false);
    state.buildings[bb.b.id].capacity = 40;
  }

  // ── Grocery (26×18) ──
  {
    const bb = new BuildingBuilder(state, 'grocery', 'FreshMart', 92, 62, 26, 18);
    bb.hours(8, 21);
    bb.room('Store', 1, 1, 24, 13, FLOOR.shop);
    bb.room('Storage', 1, 15, 24, 2, FLOOR.storage);
    bb.border(0, 0, 26, 18, [{ side: 'n', from: 3, to: 5 }]);
    bb.wall(0, 14, 25, 14, [[22, 23]]);
    const biz = addBusiness(state, 'grocery', 'FreshMart', bb.b.id, 3500, { price: 6, unitCost: 2.6, inventory: 260, inventoryMax: 400, overheadPerWeek: 350 });
    for (const sx of [8, 12, 16, 20]) {
      bb.furn('shelf', sx, 3, 1, 9);
      bb.fac('shelf', sx + 1, 5); bb.fac('shelf', sx + 1, 9); bb.fac('shelf', sx - 1, 7);
    }
    for (const cy of [7, 11]) {
      bb.furn('counter', 3, cy, 1, 2);
      const reg = bb.fac('register', 2, cy, { staff: true, capacity: 2 });
      bb.fac('checkout', 4, cy, { capacity: 1 });
      addRole(biz, 'Cashier', 'service', 13, 8, 15, [0, 1, 2, 3, 4, 5, 6], reg.id);
      addRole(biz, 'Cashier', 'service', 13, 14, 21, [0, 1, 2, 3, 4, 5, 6], reg.id);
    }
    bb.furn('shelf', 2, 15, 10, 1);
    bb.furn('shelf', 13, 16, 8, 1);
    state.buildings[bb.b.id].capacity = 30;
  }

  // ── Park (48×48) ──
  {
    const bb = new BuildingBuilder(state, 'park', 'Willow Park', 124, 62, 48, 48);
    bb.room('Lawn', 0, 0, 48, 48, FLOOR.park);
    bb.room('Path', 0, 22, 48, 3, FLOOR.parkPath);
    bb.room('Path', 22, 0, 3, 48, FLOOR.parkPath);
    bb.furn('pond', 30, 30, 12, 8);
    const trees = [[4, 4], [10, 7], [15, 3], [5, 14], [13, 15], [30, 5], [38, 4], [42, 12], [33, 14], [6, 32], [12, 38], [4, 42], [16, 30], [44, 42], [30, 42], [41, 26], [8, 26]];
    for (const [tx, ty] of trees) bb.furn('tree', tx, ty, 2, 2);
    const benches = [[18, 19], [27, 19], [18, 27], [27, 27], [8, 20], [37, 20], [35, 40], [26, 36]];
    for (const [bx, by] of benches) {
      bb.furn('bench', bx, by, 2, 1);
      const g = newGroup();
      const up = by < 23 || by === 36;
      bb.fac('bench', bx, up ? by - 1 : by + 1, { group: g });
      bb.fac('bench', bx + 1, up ? by - 1 : by + 1, { group: g });
    }
    for (const [wx, wy] of [[8, 10], [36, 9], [10, 36], [20, 42], [44, 33], [28, 12]]) bb.fac('walkspot', wx, wy, { capacity: 4 });
    // restroom kiosk
    bb.border(40, 0, 7, 6, [{ side: 'w', from: 2, to: 3 }], false);
    bb.room('Restroom', 41, 1, 5, 4, FLOOR.bath);
    bb.furn('toilet', 45, 1, 1, 1); bb.fac('toilet', 44, 1);
    bb.furn('toilet', 45, 4, 1, 1); bb.fac('toilet', 44, 4);
    state.buildings[bb.b.id].capacity = 120;
  }

  // ── Landlord (no building) ──
  const landlord = addBusiness(state, 'landlord', 'Maple Housing Co.', null, 2000, { overheadPerWeek: 0 });
  state.landlordBusiness = landlord.id;

  state.traffic = new Array(WORLD_W * WORLD_H).fill(0);
  return state;
}
