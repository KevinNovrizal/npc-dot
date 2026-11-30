import type { Needs, StatSample } from '../types';
import type { Simulation } from '../sim';
import { NEED_KEYS } from '../npc/needs';
import { isFriend } from '../npc/relationships';

export function computeStats(sim: Simulation): StatSample {
  const st = sim.state;
  const n = st.npcs.length || 1;
  const avgNeeds = Object.fromEntries(NEED_KEYS.map((k) => [k, 0])) as Needs;
  let employed = 0, retired = 0, homeless = 0, wallet = 0, income = 0, mood = 0, stress = 0, friendships = 0, students = 0;
  for (const p of st.npcs) {
    if (p.job) employed++;
    if (p.retired) retired++;
    if (p.student) students++;
    if (p.homeUnitId === null) homeless++;
    wallet += st.accounts[p.account].balance;
    income += p.lastWeekIncome;
    mood += p.mood;
    stress += p.stress;
    for (const k of NEED_KEYS) avgNeeds[k] += p.needs[k] / n;
    for (const k in p.rels) if (+k > p.id && isFriend(p, +k)) friendships++;
  }
  return {
    t: st.t, population: st.npcs.length, employed, unemployed: st.npcs.length - employed - retired - students, retired, homeless,
    avgWallet: wallet / n, avgWeeklyIncome: income / n, avgNeeds, avgMood: mood / n, avgStress: stress / n,
    chatsToday: st.counters.chatsToday, friendships, transactionsToday: st.counters.transactionsToday, moneyFlowToday: st.counters.moneyFlowToday,
  };
}

export function sampleStats(sim: Simulation) {
  const s = computeStats(sim);
  sim.state.stats.push(s);
  if (sim.state.stats.length > 24 * 21) sim.state.stats.shift();
}

export function rollDaily(sim: Simulation, day: number) {
  const st = sim.state;
  const c = st.counters;
  st.daily.push({ day, chats: c.chatsToday, transactions: c.transactionsToday, moneyFlow: Math.round(c.moneyFlowToday), meals: c.mealsToday, hires: c.hiresToday, fires: c.firesToday });
  if (st.daily.length > 60) st.daily.shift();
  st.counters = { chatsToday: 0, transactionsToday: 0, moneyFlowToday: 0, mealsToday: 0, hiresToday: 0, firesToday: 0 };
}
