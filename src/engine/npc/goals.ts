import type { Goal, GoalType, Npc } from '../types';
import type { Simulation } from '../sim';
import { countFriends } from './relationships';

export const GOAL_LABEL: Record<GoalType, string> = {
  findJob: 'Find a job', saveMoney: 'Save money', makeFriends: 'Make friends', improveSkills: 'Improve skills',
  getPromoted: 'Get promoted', findHome: 'Find a home', findPartner: 'Find a partner', treatYourself: 'Treat themself',
};

function has(n: Npc, t: GoalType) { return n.goals.some((g) => g.type === t); }
function add(n: Npc, sim: Simulation, type: GoalType, target = 0) {
  if (!has(n, type)) n.goals.push({ type, target, createdAt: sim.t } as Goal);
}
function drop(n: Npc, type: GoalType) { n.goals = n.goals.filter((g) => g.type !== type); }

/** Daily goal refresh: goals appear, complete and fade based on circumstances and personality. */
export function refreshGoals(n: Npc, sim: Simulation) {
  const p = n.personality;
  const wallet = sim.wallet(n);
  const complete = (type: GoalType, text: string) => {
    if (!has(n, type)) return;
    drop(n, type);
    sim.emit({ type: 'goal_completed', actors: [n.id], text: `${n.name}: ${text}`, importance: 0.45, mem: [[n.id, 'goal_completed', 0.45]] });
  };

  if (!n.job && !n.retired && !n.student) add(n, sim, 'findJob'); else drop(n, 'findJob');
  if (n.homeUnitId === null) add(n, sim, 'findHome'); else drop(n, 'findHome');

  const saveTarget = Math.round(800 + p.discipline * 1500 + p.greed * 1000);
  const sg = n.goals.find((g) => g.type === 'saveMoney');
  if (sg && wallet >= sg.target) complete('saveMoney', `reached savings of $${sg.target}`);
  else if (!sg && (p.discipline > 0.5 || p.greed > 0.55 || wallet < 300) && wallet < saveTarget) add(n, sim, 'saveMoney', saveTarget);

  const friends = countFriends(n);
  const mg = n.goals.find((g) => g.type === 'makeFriends');
  if (mg && friends >= mg.target) complete('makeFriends', `now has ${friends} friends`);
  else if (!mg && friends < 1 + Math.round(p.extroversion * 4)) add(n, sim, 'makeFriends', 1 + Math.round(p.extroversion * 4));

  if (p.ambition > 0.55 && !n.retired) add(n, sim, 'improveSkills');
  if (n.job && p.ambition > 0.6) add(n, sim, 'getPromoted');
  if (n.partnerId === null && p.romance > 0.6 && n.age < 60) add(n, sim, 'findPartner'); else if (n.partnerId !== null) drop(n, 'findPartner');
  if (wallet > 1500 && p.impulsiveness > 0.5 && n.stress > 35 && sim.rng.chance(0.4)) add(n, sim, 'treatYourself');
  // goals fade after two weeks when unrealistic
  n.goals = n.goals.filter((g) => g.type === 'findJob' || g.type === 'findHome' || sim.t - g.createdAt < 14 * 1440);
}
