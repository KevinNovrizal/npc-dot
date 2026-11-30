import { useState } from 'react';
import type { Game } from '../game';
import { actionLabel } from '../engine/ai/executor';
import { statusLine } from './NpcPanel';
import { money } from './hooks';

type Sort = 'name' | 'mood' | 'money' | 'friends';

export function People({ game }: { game: Game }) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('name');
  const st = game.sim.state;
  let list = st.npcs.filter((n) => n.name.toLowerCase().includes(q.toLowerCase()));
  const friends = (id: number) => Object.values(st.npcs[id].rels).filter((r) => r.aff >= 35 && r.fam >= 30).length;
  list = list.slice().sort((a, b) =>
    sort === 'name' ? a.name.localeCompare(b.name) : sort === 'mood' ? b.mood - a.mood : sort === 'money' ? st.accounts[b.account].balance - st.accounts[a.account].balance : friends(b.id) - friends(a.id));
  return (
    <div className="panel-body">
      <input className="search" placeholder="Search residents…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="seg">
        {(['name', 'mood', 'money', 'friends'] as Sort[]).map((k) => <button key={k} className={sort === k ? 'active' : ''} onClick={() => setSort(k)}>{k[0].toUpperCase() + k.slice(1)}</button>)}
      </div>
      <ul className="list rel-list">
        {list.map((n) => (
          <li key={n.id} onClick={() => game.focusNpc(n.id, true)}>
            <span className="dot" style={{ background: n.color }} />
            <span className="grow">{n.name}<small className="tag">{statusLine(game, n).split(' · ')[0]}</small><br /><span className="mini">{actionLabel(game.sim, n)}</span></span>
            <span className="mini right">{money(st.accounts[n.account].balance)}<br />☺ {Math.round(n.mood)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
