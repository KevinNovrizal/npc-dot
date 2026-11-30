import type { Game } from '../game';
import { computeStats } from '../engine/systems/stats';
import type { NeedKey } from '../engine/types';
import { money } from './hooks';
import { Bar } from './NpcPanel';

export function Sparkline({ values, color = 'var(--accent)', height = 40 }: { values: number[]; color?: string; height?: number }) {
  if (values.length < 2) return <div className="spark-empty muted">Collecting data…</div>;
  const w = 300;
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${height - 3 - ((v - min) / span) * (height - 6)}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" role="img">
      <polyline points={`0,${height} ${pts} ${w},${height}`} fill={color} opacity="0.1" stroke="none" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

const NEEDS: NeedKey[] = ['hunger', 'energy', 'hygiene', 'bladder', 'social', 'fun'];

export function Dashboard({ game }: { game: Game }) {
  const sim = game.sim;
  const st = sim.state;
  const s = computeStats(sim);
  const hist = st.stats.slice(-24 * 7);
  const beds = st.units.reduce((a, u) => a + u.beds, 0);
  const housed = st.npcs.length - s.homeless;
  const daily = st.daily.slice(-14);
  const today = st.counters;
  const bizBal = st.businesses.reduce((a, b) => a + st.accounts[b.account].balance, 0);
  return (
    <div className="panel-body dash">
      <div className="kpis">
        <div><label>Population</label><b>{s.population}</b></div>
        <div><label>Employed</label><b>{s.employed}</b></div>
        <div><label>Unemployed</label><b>{s.unemployed}</b></div>
        <div><label>Retired · Students</label><b>{s.retired} · {st.npcs.filter((n) => n.student).length}</b></div>
        <div><label>Avg wallet</label><b>{money(s.avgWallet)}</b></div>
        <div><label>Avg weekly income</label><b>{money(s.avgWeeklyIncome)}</b></div>
        <div><label>Housed</label><b>{housed}/{beds} beds</b></div>
        <div><label>Homeless</label><b className={s.homeless ? 'neg' : ''}>{s.homeless}</b></div>
        <div><label>Friendships</label><b>{s.friendships}</b></div>
        <div><label>Couples</label><b>{st.npcs.filter((n) => n.partnerId !== null).length / 2}</b></div>
      </div>
      <h4>Average mood (7 days)</h4>
      <Sparkline values={hist.map((h) => h.avgMood)} color="#3fa66b" />
      <h4>Average wallet (7 days)</h4>
      <Sparkline values={hist.map((h) => h.avgWallet)} color="#5b6ee1" />
      <h4>Employment (7 days)</h4>
      <Sparkline values={hist.map((h) => h.employed)} color="#c58b5a" />
      <h4>Population needs</h4>
      {NEEDS.map((k) => <Bar key={k} label={k[0].toUpperCase() + k.slice(1)} v={s.avgNeeds[k]} />)}
      <Bar label="Stress" v={s.avgStress} color="#d46a6a" />
      <h4>Today</h4>
      <div className="kpis">
        <div><label>Conversations</label><b>{today.chatsToday}</b></div>
        <div><label>Meals</label><b>{today.mealsToday}</b></div>
        <div><label>Transactions</label><b>{today.transactionsToday}</b></div>
        <div><label>Money moved</label><b>{money(today.moneyFlowToday)}</b></div>
        <div><label>Hires · Fires</label><b>{today.hiresToday} · {today.firesToday}</b></div>
        <div><label>Business cash</label><b>{money(bizBal)}</b></div>
      </div>
      {daily.length > 1 && (
        <>
          <h4>Social activity (conversations/day)</h4>
          <Sparkline values={daily.map((d) => d.chats)} color="#8a7ad6" />
          <h4>Economic activity (money moved/day)</h4>
          <Sparkline values={daily.map((d) => d.moneyFlow)} color="#2aa198" />
        </>
      )}
      <h4>Businesses</h4>
      <ul className="list">
        {st.businesses.map((b) => (
          <li key={b.id} onClick={() => b.buildingId !== null && game.focusBuilding(b.buildingId)}>
            <span className="grow"><b>{b.name}</b> <span className="muted">· {b.roles.filter((r) => r.holder !== null).length}/{b.roles.length} staff</span></span>
            <span className="mini">{money(st.accounts[b.account].balance)}</span>
          </li>
        ))}
      </ul>
      <p className="muted small">Simulation: {(sim.perf.stepMs).toFixed(2)} ms/step · {Math.round(game.fps)} fps · {sim.nav.stats.searches} paths ({sim.nav.stats.cacheHits} cached)</p>
    </div>
  );
}
