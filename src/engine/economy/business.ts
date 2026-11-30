import type { Business, Npc } from '../types';
import type { Simulation } from '../sim';
import { dayIndex, weekday } from '../core/clock';
import { endAction } from '../ai/executor';

function employees(sim: Simulation, biz: Business): Npc[] {
  return biz.roles.filter((r) => r.holder !== null).map((r) => sim.npc(r.holder!));
}

export function avgWage(sim: Simulation): number {
  const ws = sim.state.businesses.flatMap((b) => b.roles.map((r) => r.wage));
  return ws.reduce((a, b) => a + b, 0) / Math.max(1, ws.length);
}

export function fire(sim: Simulation, npc: Npc, reason: string) {
  if (!npc.job) return;
  const biz = sim.business(npc.job.businessId);
  biz.roles[npc.job.roleId].holder = null;
  npc.job = null;
  if (npc.action?.def === 'work') endAction(sim, npc, false, 'fired');
  npc.stress = Math.min(100, npc.stress + 25);
  sim.state.counters.firesToday++;
  sim.emit({ type: 'fired', actors: [npc.id], building: biz.buildingId, text: `${npc.name} was let go from ${biz.name} (${reason})`, importance: 0.85, mem: [[npc.id, 'fired', 0.85]] });
}

export function quit(sim: Simulation, npc: Npc) {
  if (!npc.job) return;
  const biz = sim.business(npc.job.businessId);
  biz.roles[npc.job.roleId].holder = null;
  npc.job = null;
  if (npc.action?.def === 'work') endAction(sim, npc, false, 'quit');
  sim.emit({ type: 'quit', actors: [npc.id], building: biz.buildingId, text: `${npc.name} quit their job at ${biz.name}`, importance: 0.7, mem: [[npc.id, 'quit', 0.7]] });
}

/** Hourly: restocking, absence checks at shift end, Friday payroll. */
export function hourlyEconomy(sim: Simulation, h: number) {
  const st = sim.state;
  const wd = weekday(st.t);
  // absence check: a role whose shift just ended and the holder barely worked
  for (const biz of st.businesses) {
    for (const r of biz.roles) {
      if (r.holder === null || !r.days.includes(wd) || h !== r.shiftEnd) continue;
      const n = sim.npc(r.holder);
      const shiftMin = (r.shiftEnd - r.shiftStart) * 60;
      if (n.job && n.job.todayMinutes < shiftMin * 0.4) {
        n.job.absentCount++;
        n.job.performance = Math.max(0, n.job.performance - 7);
        n.job.warnings++;
        sim.emit({ type: 'absent', actors: [n.id], building: biz.buildingId, text: `${n.name} missed most of their shift at ${biz.name}`, importance: 0.45, mem: [[n.id, 'warned', 0.45]] });
      }
    }
  }
  // morning deliveries
  if (h === 6) {
    for (const biz of st.businesses) {
      if (biz.inventoryMax <= 0 || biz.inventory > biz.inventoryMax * 0.6) continue;
      const want = biz.inventoryMax - biz.inventory;
      const afford = Math.floor(st.accounts[biz.account].balance / biz.unitCost);
      const qty = Math.min(want, afford);
      if (qty <= 0) {
        sim.emit({ type: 'business_trouble', actors: [], building: biz.buildingId, text: `${biz.name} cannot afford new stock`, importance: 0.5 });
        continue;
      }
      sim.pay(biz.account, st.outsideAccount, qty * biz.unitCost, 'wholesale stock');
      biz.inventory += qty;
      sim.emit({ type: 'restocked', actors: [], building: biz.buildingId, text: `${biz.name} received ${qty} units of stock`, importance: 0.1 });
    }
  }
  if (wd === 4 && h === 18) weeklyPayroll(sim);
}

/** Friday 18:00: pay wages for hours worked, then performance reviews, promotions, firing and quitting. */
export function weeklyPayroll(sim: Simulation) {
  const st = sim.state;
  const avg = avgWage(sim);
  for (const biz of st.businesses) {
    for (const n of employees(sim, biz)) {
      const job = n.job!;
      const role = biz.roles[job.roleId];
      const due = Math.round(job.hoursThisWeek * role.wage * (1 + 0.1 * (job.level - 1)) * 100) / 100;
      if (due > 0) {
        const bal = st.accounts[biz.account].balance;
        const paid = Math.min(due, Math.max(0, bal));
        if (paid > 0) sim.pay(biz.account, n.account, paid, 'salary');
        job.earnedThisWeek = paid;
        if (paid < due - 0.01) {
          biz.missedPayroll++;
          job.satisfaction = Math.max(0, job.satisfaction - 25);
          sim.emit({ type: 'missed_salary', actors: [n.id], building: biz.buildingId, text: `${biz.name} could only pay ${n.name} $${paid.toFixed(0)} of $${due.toFixed(0)}`, importance: 0.65, mem: [[n.id, 'missed_salary', 0.65]] });
        } else {
          sim.emit({ type: 'paid', actors: [n.id], building: biz.buildingId, text: `${n.name} received $${paid.toFixed(0)} salary from ${biz.name}`, importance: 0.15 });
        }
      }
      job.hoursThisWeek = 0;
      // review
      const weeks = (st.t - job.since) / (7 * 1440);
      const p = n.personality;
      const wageRel = role.wage * (1 + 0.1 * (job.level - 1)) / avg;
      job.satisfaction = Math.max(0, Math.min(100, job.satisfaction + (wageRel - 1) * 10 + (50 - n.stress) * 0.1 + (job.performance - 50) * 0.05));
      if (job.warnings >= 3 || (job.performance < 30 && weeks >= 1)) { fire(sim, n, job.warnings >= 3 ? 'repeated absences' : 'poor performance'); continue; }
      if (job.performance > 72 && weeks >= 2 && sim.rng.chance(0.06 + p.ambition * 0.14)) {
        job.level++;
        job.satisfaction = Math.min(100, job.satisfaction + 15);
        n.goals = n.goals.filter((g) => g.type !== 'getPromoted');
        sim.emit({ type: 'promoted', actors: [n.id], building: biz.buildingId, text: `${n.name} was promoted to level ${job.level} at ${biz.name}`, importance: 0.75, mem: [[n.id, 'promoted', 0.75]] });
        continue;
      }
      if (job.satisfaction < 22 && (sim.wallet(n) > 900 || p.risk > 0.7) && sim.rng.chance(0.5)) quit(sim, n);
      job.warnings = Math.max(0, job.warnings - 1);
    }
  }
}

/** Monday 00:00: rent, pensions, business overhead, landlord maintenance. */
export function weeklyRentAndBills(sim: Simulation) {
  const st = sim.state;
  const landlord = sim.business(st.landlordBusiness);
  for (const n of st.npcs) {
    n.lastWeekIncome = n.incomeWeek; n.lastWeekExpenses = n.expensesWeek;
    n.incomeWeek = 0; n.expensesWeek = 0;
    if ((n.retired || n.student) && n.pension > 0) sim.pay(st.outsideAccount, n.account, n.pension, n.retired ? 'pension' : 'study grant');
  }
  for (const u of st.units) {
    if (!u.residents.length) continue;
    const share = Math.round((u.rent / u.residents.length) * 100) / 100;
    for (const id of u.residents.slice()) {
      const n = sim.npc(id);
      if (sim.pay(n.account, landlord.account, share, 'rent')) {
        n.rentArrears = 0;
      } else {
        // a partner/household member with money may cover it
        const helper = u.residents.map((r) => sim.npc(r)).find((r) => r.id !== id && sim.wallet(r) > share * 3 && (r.rels[id]?.aff ?? 0) > 40);
        if (helper && sim.pay(helper.account, landlord.account, share, 'rent (covered)')) {
          sim.emit({ type: 'helped', actors: [helper.id, n.id], building: u.buildingId, text: `${helper.name} covered ${n.name}'s rent`, importance: 0.6, mem: [[n.id, 'helped', 0.6, helper.id]] });
          continue;
        }
        n.rentArrears++;
        sim.emit({ type: 'missed_rent', actors: [n.id], building: u.buildingId, text: `${n.name} could not pay rent (${n.rentArrears} week${n.rentArrears > 1 ? 's' : ''} behind)`, importance: 0.6, mem: [[n.id, 'missed_rent', 0.6]] });
        if (n.rentArrears >= 2) {
          u.residents = u.residents.filter((r) => r !== n.id);
          n.homeUnitId = null;
          n.rentArrears = 0;
          if (n.action && n.action.facilityId !== null && sim.facility(n.action.facilityId).unitId === u.id) endAction(sim, n, false, 'evicted');
          sim.emit({ type: 'evicted', actors: [n.id], building: u.buildingId, text: `${n.name} was evicted from ${u.name}`, importance: 0.9, mem: [[n.id, 'evicted', 0.9]] });
        }
      }
    }
  }
  for (const biz of st.businesses) {
    if (biz.overheadPerWeek > 0) {
      const amt = Math.min(biz.overheadPerWeek, Math.max(0, st.accounts[biz.account].balance));
      if (amt > 0) sim.pay(biz.account, st.outsideAccount, amt, 'utilities & overhead');
    }
    // retained earnings above a reserve are paid out to outside investors (dividends)
    const reserve = 6000 + biz.roles.length * 400;
    const bal = st.accounts[biz.account].balance;
    if (biz.kind !== 'landlord' && bal > reserve) {
      sim.pay(biz.account, st.outsideAccount, Math.round((bal - reserve) * 0.5), 'dividends');
    }
    biz.revenueWeek = 0; biz.expensesWeek = 0;
  }
  // landlord: maintenance and property tax to the outside economy
  const lb = st.accounts[landlord.account].balance;
  if (lb > 2000) sim.pay(landlord.account, st.outsideAccount, (lb - 2000) * 0.6, 'maintenance & property tax');
}

/** Midnight: roll business day history, broke checks. */
export function dailyEconomy(sim: Simulation) {
  const st = sim.state;
  const day = dayIndex(st.t) - 1;
  for (const biz of st.businesses) {
    biz.history.push({ day, revenue: Math.round(biz.revenueToday), expenses: Math.round(biz.expensesToday), balance: Math.round(st.accounts[biz.account].balance) });
    if (biz.history.length > 60) biz.history.shift();
    biz.revenueToday = 0; biz.expensesToday = 0; biz.customersToday = 0;
  }
  for (const n of st.npcs) {
    if (sim.wallet(n) < 20 && !n.memories.some((m) => m.type === 'broke' && st.t - m.t < 7 * 1440)) {
      sim.emit({ type: 'broke', actors: [n.id], building: null, text: `${n.name} ran out of money`, importance: 0.6, mem: [[n.id, 'broke', 0.6]] });
    }
    // clean expired cooldowns
    for (const k in n.cooldowns) if (n.cooldowns[k] < st.t) delete n.cooldowns[k];
  }
}
