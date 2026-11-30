import type { ActionInstance, Npc } from '../types';
import type { Simulation } from '../sim';

export interface Candidate {
  facilityId: number | null;
  buildingId: number | null;
  targetNpc: number | null;
  x: number;
  y: number;
  data?: Record<string, number>;
}

export type ActionCategory = 'survival' | 'economic' | 'work' | 'social' | 'leisure' | 'housing' | 'idle';

/**
 * A reusable, self-contained action module.
 * The executor (ai/executor.ts) runs every action through the same lifecycle:
 * candidates → score → start (reserve + path) → travel → onArrive → perMinute… → isDone/endAt → onEnd.
 */
export interface ActionDef {
  id: string;
  label: string;
  category: ActionCategory;
  /** higher priority may interrupt lower priority even when the current action is not interruptible */
  priority: number;
  interruptible: boolean;
  /** others may start a conversation with an NPC doing this */
  social: boolean;
  /** minutes before this action can be chosen again after it ends */
  cooldown?: number;
  candidates(npc: Npc, sim: Simulation): Candidate[];
  /** utility before travel penalty; return <= 0 to reject */
  score(npc: Npc, c: Candidate, sim: Simulation): number;
  /** perform duration in minutes; Infinity = until isDone */
  duration(npc: Npc, c: Candidate, sim: Simulation): number;
  /** money the NPC expects to spend — drives budgeting penalty */
  cost?(npc: Npc, c: Candidate, sim: Simulation): number;
  onArrive?(npc: Npc, inst: ActionInstance, sim: Simulation): boolean;
  perMinute?(npc: Npc, inst: ActionInstance, sim: Simulation, dt: number): void;
  isDone?(npc: Npc, inst: ActionInstance, sim: Simulation): boolean;
  /** failure condition evaluated every minute (destination closed, partner left …) */
  failIf?(npc: Npc, inst: ActionInstance, sim: Simulation): string | null;
  /** optional follow-up leg (e.g. shelf → checkout) */
  nextLeg?(npc: Npc, inst: ActionInstance, sim: Simulation): Candidate | null;
  onEnd?(npc: Npc, inst: ActionInstance, sim: Simulation, ok: boolean, reason: string): void;
  /** text shown in the inspector */
  describe?(npc: Npc, inst: ActionInstance, sim: Simulation): string;
}
