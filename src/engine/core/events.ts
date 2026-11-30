import type { MemoryType, SimEvent } from '../types';

export interface EmitSpec {
  type: string;
  actors: number[];
  text: string;
  importance: number;
  building?: number | null;
  data?: Record<string, number>;
  /** memories this event should create: [npcId, memoryType, importance, otherNpc?] */
  mem?: [number, MemoryType, number, number?][];
}

export type EventListener = (e: SimEvent, spec: EmitSpec) => void;

/** Synchronous typed event bus. Systems subscribe; the simulation is the only publisher. */
export class EventBus {
  private listeners: EventListener[] = [];
  on(fn: EventListener): () => void {
    this.listeners.push(fn);
    return () => { this.listeners = this.listeners.filter((l) => l !== fn); };
  }
  publish(e: SimEvent, spec: EmitSpec) {
    for (const l of this.listeners) l(e, spec);
  }
}
