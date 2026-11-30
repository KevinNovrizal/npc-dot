import { useEffect, useReducer } from 'react';
import type { Game } from '../game';

/** Re-render on the game's UI tick (~4 Hz). React never renders NPCs; it only reads snapshots. */
export function useGameTick(game: Game | null) {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    if (!game) return;
    const off = game.subscribe(force);
    return () => { off(); };
  }, [game]);
}

export const money = (v: number) => `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
export const pct = (v: number) => `${Math.round(v)}`;
