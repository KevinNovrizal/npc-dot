import type { Memory, MemoryType, Npc } from '../types';

export const MEMORY_CAP = 40;
export const MEMORY_THRESHOLD = 0.25;

const LABELS: Record<MemoryType, string> = {
  met: 'Met', friends: 'Became friends with', close_friends: 'Became close friends with', argued: 'Argued with',
  made_up: 'Made up with', dating: 'Started dating', broke_up: 'Broke up with', helped: 'Was helped by',
  hired: 'Got hired at', rejected: 'Was rejected by', fired: 'Was fired from', quit: 'Quit job at', promoted: 'Promoted at',
  missed_salary: 'Salary not paid by', missed_rent: 'Could not pay rent', evicted: 'Was evicted', moved_in: 'Moved into',
  broke: 'Ran out of money', goal_completed: 'Achieved a goal', great_meal: 'Enjoyed a meal at', warned: 'Got a warning at',
};
export function memoryLabel(type: MemoryType): string {
  return LABELS[type];
}

/** Store a structured memory. Keeps the list capped by dropping the least relevant (importance × recency). */
export function remember(npc: Npc, m: Memory) {
  if (m.importance < MEMORY_THRESHOLD) return;
  // collapse repeats of the same kind with the same person within a day
  const dup = npc.memories.find((x) => x.type === m.type && x.other === m.other && x.building === m.building && m.t - x.t < 1440);
  if (dup) {
    dup.t = m.t;
    dup.importance = Math.min(1, Math.max(dup.importance, m.importance) + 0.05);
    return;
  }
  npc.memories.push(m);
  if (npc.memories.length > MEMORY_CAP) {
    let worst = 0, worstScore = Infinity;
    for (let i = 0; i < npc.memories.length; i++) {
      const x = npc.memories[i];
      const ageDays = (m.t - x.t) / 1440;
      const s = x.importance / (1 + ageDays * 0.15);
      if (s < worstScore) { worstScore = s; worst = i; }
    }
    npc.memories.splice(worst, 1);
  }
}

/** Sum of signed feelings toward another NPC drawn from memories (used as a behaviour bias). */
export function memoryBiasToward(npc: Npc, other: number): number {
  let b = 0;
  for (const m of npc.memories) {
    if (m.other !== other) continue;
    if (m.type === 'argued') b -= 12 * m.importance;
    if (m.type === 'made_up' || m.type === 'helped') b += 6 * m.importance;
    if (m.type === 'friends' || m.type === 'close_friends') b += 8 * m.importance;
  }
  return b;
}

export function hasMemory(npc: Npc, type: MemoryType, pred: (m: Memory) => boolean = () => true, withinMin = Infinity, now = 0): boolean {
  return npc.memories.some((m) => m.type === type && pred(m) && now - m.t <= withinMin);
}
