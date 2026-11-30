import { useState } from 'react';
import type { Game } from '../game';
import { formatStamp } from '../engine/core/clock';

const FILTERS = { important: 0.45, notable: 0.25, all: 0 } as const;
type F = keyof typeof FILTERS;

const EMOJI: Record<string, string> = {
  met: '👋', friends: '🤝', close_friends: '💛', argued: '⚡', made_up: '🕊️', dating: '♥', hired: '💼', rejected: '✖', fired: '📦', quit: '🚪',
  promoted: '⭐', paid: '💵', missed_salary: '⚠️', missed_rent: '⚠️', evicted: '🏚️', moved_in: '🏠', broke: '🪙', goal_completed: '🎯',
  ate_out: '🍽️', bought_groceries: '🛒', late: '⏰', absent: '⏰', restocked: '📦', business_trouble: '📉', helped: '🤲',
};

export function Feed({ game }: { game: Game }) {
  const [f, setF] = useState<F>('notable');
  const st = game.sim.state;
  const events = st.events.filter((e) => e.importance >= FILTERS[f]).slice(-120).reverse();
  return (
    <div className="panel-body">
      <div className="seg">
        {(Object.keys(FILTERS) as F[]).map((k) => <button key={k} className={f === k ? 'active' : ''} onClick={() => setF(k)}>{k[0].toUpperCase() + k.slice(1)}</button>)}
      </div>
      {events.length === 0 && <p className="muted">Nothing has happened yet. Give it a minute…</p>}
      <ul className="list feed">
        {events.map((e) => (
          <li key={e.id} onClick={() => (e.actors.length ? game.focusNpc(e.actors[0], false) : e.building !== null && game.focusBuilding(e.building))}>
            <span className="emo">{EMOJI[e.type] ?? '•'}</span>
            <span className="grow">{e.text}</span>
            <span className="stamp">{formatStamp(e.t)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
