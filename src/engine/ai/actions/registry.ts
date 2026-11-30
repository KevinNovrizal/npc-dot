import type { ActionDef } from '../types';

/** Action registry. Modules register themselves via actions/index.ts; the brain iterates ACTIONS. */
export const ACTIONS: ActionDef[] = [];
export const ACTION_MAP: Record<string, ActionDef> = {};

export function registerAction(...defs: ActionDef[]) {
  for (const d of defs) {
    if (ACTION_MAP[d.id]) continue;
    ACTIONS.push(d);
    ACTION_MAP[d.id] = d;
  }
}
