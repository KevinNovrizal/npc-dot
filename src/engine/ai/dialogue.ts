import type { Npc } from '../types';
import type { Simulation } from '../sim';
import type { RelLabel } from '../npc/relationships';
import { hourOfDay } from '../core/clock';

/** Lightweight contextual dialogue: template lines chosen from relationship, needs, job and time. */
const GREET: Record<RelLabel, string[]> = {
  stranger: ['Hi there.', 'Hello!', 'Nice day, huh?'],
  acquaintance: ['Hey!', 'Oh, hi again!', 'How are you?'],
  friend: ['Hey you!', 'Good to see you!', 'What’s up?'],
  'close friend': ['There you are!', 'Missed you!', 'Bestie!'],
  rival: ['…', 'Oh. It’s you.', 'Hmph.'],
  partner: ['Hi love ♥', 'Hey dear', 'Missed you ♥'],
  household: ['Hey roomie', 'Morning!'],
};

export function greetLine(sim: Simulation, label: RelLabel): string {
  return sim.rng.pick(GREET[label]);
}

export function topicLine(sim: Simulation, a: Npc, b: Npc): string {
  const h = hourOfDay(sim.t);
  const pool: string[] = [];
  if (a.job) pool.push(`Work at ${sim.business(a.job.businessId).name} is ${a.job.satisfaction > 60 ? 'going great' : 'exhausting'}.`);
  if (!a.job && !a.retired) pool.push('Still looking for a job…', 'Know anyone hiring?');
  if (a.retired) pool.push('Retirement is lovely.', 'Back in my day…');
  if (sim.wallet(a) < 150) pool.push('Money’s tight this week.');
  if (a.needs.hunger < 40) pool.push('I’m starving.');
  if (a.needs.energy < 35) pool.push('So tired today.');
  if (a.needs.fun < 35) pool.push('I need a break.');
  if (h < 11) pool.push('Morning coffee is everything.');
  if (h > 18) pool.push('Long day, huh?');
  if (b.job && a.job && b.job.businessId === a.job.businessId) pool.push('Did you see the new memo?');
  pool.push('Have you been to the park lately?', 'The bistro has a new menu!', 'Nice weather today.', 'Ha ha, totally!');
  return sim.rng.pick(pool);
}

export const ARGUE = ['You never listen!', 'That’s not fair!', 'Unbelievable!', 'Leave me alone!', 'Are you serious?'];
export const FLIRT = ['You look nice today ♥', 'Dinner sometime? ♥', 'I like talking to you ♥'];
export const APOLOGY = ['Sorry about before.', 'Friends again?', 'I was wrong, sorry.'];
export const REFUSE = ['Not now, sorry.', 'I’m busy.', 'Maybe later.'];
