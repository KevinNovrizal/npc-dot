import { useState } from 'react';
import type { Game } from '../game';
import type { NeedKey, Npc } from '../engine/types';
import { actionLabel } from '../engine/ai/executor';
import { relLabel } from '../engine/npc/relationships';
import { memoryLabel } from '../engine/npc/memory';
import { GOAL_LABEL } from '../engine/npc/goals';
import { formatStamp } from '../engine/core/clock';
import { money } from './hooks';
import { Icon } from './icons';

const NEED_LABEL: Record<NeedKey, string> = { hunger: 'Hunger', energy: 'Energy', hygiene: 'Hygiene', bladder: 'Bladder', social: 'Social', fun: 'Fun' };

export function Bar({ v, color, label, right }: { v: number; color?: string; label: string; right?: string }) {
  const c = color ?? (v < 20 ? 'var(--bad)' : v < 45 ? 'var(--warn)' : 'var(--good)');
  return (
    <div className="bar">
      <span className="bar-label">{label}</span>
      <span className="bar-track"><span className="bar-fill" style={{ width: `${Math.max(2, Math.min(100, v))}%`, background: c }} /></span>
      <span className="bar-val">{right ?? Math.round(v)}</span>
    </div>
  );
}

export function locationOf(game: Game, n: Npc): string {
  const st = game.sim.state;
  if (n.buildingId === null) return n.action?.phase === 'travel' ? 'On the street' : 'Outdoors';
  const b = st.buildings[n.buildingId];
  if (n.homeUnitId !== null && st.units[n.homeUnitId].buildingId === b.id) {
    const u = st.units[n.homeUnitId];
    if (b.unitIds.length > 1) {
      const r = u.rect;
      if (n.x >= r.x && n.x < r.x + r.w && n.y >= r.y && n.y < r.y + r.h) return `Home · ${u.name}`;
    } else return `Home · ${u.name}`;
  }
  return b.name;
}

export function statusLine(game: Game, n: Npc): string {
  const sim = game.sim;
  if (n.job) {
    const biz = sim.state.businesses[n.job.businessId];
    return `${biz.roles[n.job.roleId].title} · ${biz.name}${n.job.level > 1 ? ` · L${n.job.level}` : ''}`;
  }
  if (n.retired) return 'Retired';
  if (n.student) return 'Student';
  return 'Unemployed';
}

type Tab = 'life' | 'mind' | 'social' | 'memory';

export function NpcPanel({ game, npc, onClose }: { game: Game; npc: Npc; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('life');
  const sim = game.sim;
  const st = sim.state;
  const wallet = st.accounts[npc.account].balance;
  const home = npc.homeUnitId !== null ? st.units[npc.homeUnitId] : null;
  return (
    <div className="panel">
      <div className="panel-head">
        <span className="avatar" style={{ background: npc.color }} />
        <div className="head-text">
          <div className="title">{npc.name}</div>
          <div className="sub">{npc.age} · {npc.gender === 'f' ? 'she' : npc.gender === 'm' ? 'he' : 'they'} · {statusLine(game, npc)}</div>
        </div>
        <button className={`icon-btn ${game.follow ? 'on' : ''}`} title="Follow" onClick={() => (game.follow ? (game.follow = false) : game.focusNpc(npc.id, true))}><Icon.target /></button>
        <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon.close /></button>
      </div>
      <div className="now">
        <div><span className="pill">{actionLabel(sim, npc)}</span></div>
        <div className="muted">{locationOf(game, npc)}</div>
      </div>
      <div className="tabs">
        {(['life', 'mind', 'social', 'memory'] as Tab[]).map((t) => (
          <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t === 'life' ? 'Life' : t === 'mind' ? 'Mind' : t === 'social' ? 'Social' : 'Memory'}</button>
        ))}
      </div>
      <div className="panel-body">
        {tab === 'life' && (
          <>
            <div className="kv-grid">
              <div><label>Wallet</label><b>{money(wallet)}</b></div>
              <div><label>Last week</label><b className={npc.lastWeekIncome - npc.lastWeekExpenses >= 0 ? 'pos' : 'neg'}>{money(npc.lastWeekIncome - npc.lastWeekExpenses)}</b></div>
              <div><label>Mood</label><b>{Math.round(npc.mood)}</b></div>
              <div><label>Stress</label><b>{Math.round(npc.stress)}</b></div>
            </div>
            <h4>Needs</h4>
            {(Object.keys(NEED_LABEL) as NeedKey[]).map((k) => <Bar key={k} label={NEED_LABEL[k]} v={npc.needs[k]} />)}
            <h4>Home</h4>
            <p className="muted">{home ? `${home.name} · ${money(home.rent)}/wk shared by ${home.residents.length} · ${home.food} groceries${npc.rentArrears ? ` · ${npc.rentArrears} wk rent behind` : ''}` : 'Homeless — sleeps in the park'}</p>
            {npc.job && (
              <>
                <h4>Career</h4>
                <Bar label="Performance" v={npc.job.performance} color="var(--accent)" />
                <Bar label="Satisfaction" v={npc.job.satisfaction} color="var(--accent)" />
                <p className="muted">
                  {money(st.businesses[npc.job.businessId].roles[npc.job.roleId].wage * (1 + 0.1 * (npc.job.level - 1)))}/h · {npc.job.hoursThisWeek.toFixed(1)} h this week · {npc.stats.shifts} shifts · late {npc.job.lateCount}×
                </p>
              </>
            )}
            <h4>Skills</h4>
            {(Object.keys(npc.skills) as (keyof Npc['skills'])[]).map((k) => <Bar key={k} label={k[0].toUpperCase() + k.slice(1)} v={npc.skills[k]} color="#8a7ad6" />)}
          </>
        )}
        {tab === 'mind' && (
          <>
            <h4>Goals</h4>
            {npc.goals.length ? <ul className="chips">{npc.goals.map((g) => <li key={g.type}>{GOAL_LABEL[g.type]}{g.target ? ` · ${g.type === 'saveMoney' ? money(g.target) : g.target}` : ''}</li>)}</ul> : <p className="muted">Content with life.</p>}
            <h4>Personality</h4>
            {Object.entries(npc.personality).map(([k, v]) => <Bar key={k} label={k[0].toUpperCase() + k.slice(1)} v={v * 100} color="#c58b5a" />)}
            <h4>Life stats</h4>
            <p className="muted">{npc.stats.meals} meals · {npc.stats.chats} conversations · {npc.stats.argues} arguments · {npc.stats.nightsSlept} nights slept · {npc.stats.purchases} purchases</p>
          </>
        )}
        {tab === 'social' && <SocialList game={game} npc={npc} />}
        {tab === 'memory' && (
          <>
            <h4>Memories</h4>
            {npc.memories.length === 0 && <p className="muted">Nothing memorable yet.</p>}
            <ul className="list">
              {npc.memories.slice().sort((a, b) => b.t - a.t).map((m, i) => (
                <li key={i}>
                  <span className="stamp">{formatStamp(m.t)}</span>
                  <span>{memoryLabel(m.type)}{m.other !== undefined ? ` ${st.npcs[m.other].name}` : m.building !== undefined && ['hired', 'rejected', 'fired', 'quit', 'promoted', 'missed_salary', 'moved_in', 'great_meal', 'warned'].includes(m.type) ? ` ${st.buildings[m.building].name}` : ''}</span>
                  <span className="imp" style={{ opacity: 0.35 + m.importance * 0.65 }}>{'●'.repeat(Math.max(1, Math.round(m.importance * 3)))}</span>
                </li>
              ))}
            </ul>
            <h4>Recent events</h4>
            <ul className="list">
              {npc.recent.slice().reverse().map((id) => st.events.find((e) => e.id === id)).filter(Boolean).slice(0, 12).map((e) => (
                <li key={e!.id}><span className="stamp">{formatStamp(e!.t)}</span><span>{e!.text}</span></li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

function SocialList({ game, npc }: { game: Game; npc: Npc }) {
  const st = game.sim.state;
  const rels = Object.entries(npc.rels).map(([k, r]) => ({ id: +k, r, label: relLabel(npc, +k, r) })).filter((x) => x.r.fam >= 3 || x.label === 'rival' || x.label === 'partner');
  rels.sort((a, b) => b.r.aff + b.r.fam - (a.r.aff + a.r.fam));
  if (!rels.length) return <p className="muted">Hasn’t met anyone yet.</p>;
  return (
    <ul className="list rel-list">
      {rels.slice(0, 40).map(({ id, r, label }) => (
        <li key={id} onClick={() => game.focusNpc(id, false)}>
          <span className="dot" style={{ background: st.npcs[id].color }} />
          <span className="grow">{st.npcs[id].name}<small className={`tag tag-${label.replace(' ', '-')}`}>{label}</small></span>
          <span className="mini">♥{Math.round(r.aff)} · fam {Math.round(r.fam)}{r.conflict > 5 ? ` · ⚡${Math.round(r.conflict)}` : ''}</span>
        </li>
      ))}
    </ul>
  );
}
