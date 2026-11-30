import type { Game } from '../game';
import type { Building } from '../engine/types';
import { actionLabel } from '../engine/ai/executor';
import { money } from './hooks';
import { Icon } from './icons';
import { Sparkline } from './Dashboard';

const TYPE_LABEL: Record<Building['type'], string> = { house: 'House', apartment: 'Apartment block', office: 'Office', grocery: 'Grocery store', restaurant: 'Restaurant', cafe: 'Cafe', park: 'Park' };

export function BuildingPanel({ game, b, onClose }: { game: Game; b: Building; onClose: () => void }) {
  const sim = game.sim;
  const st = sim.state;
  const open = sim.isOpen(b.id);
  const inside = st.npcs.filter((n) => n.buildingId === b.id && n.action?.phase === 'perform');
  const biz = b.businessId !== null ? st.businesses[b.businessId] : null;
  const residents = b.unitIds.flatMap((u) => st.units[u].residents);
  return (
    <div className="panel">
      <div className="panel-head">
        <span className="avatar sq">{TYPE_LABEL[b.type][0]}</span>
        <div className="head-text">
          <div className="title">{b.name}</div>
          <div className="sub">{TYPE_LABEL[b.type]} · {b.rect.w}×{b.rect.h} m{b.type !== 'house' && b.type !== 'apartment' && b.type !== 'park' ? ` · ${String(b.open).padStart(2, '0')}:00–${String(b.close).padStart(2, '0')}:00` : ''}</div>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon.close /></button>
      </div>
      <div className="now">
        <span className={`pill ${open ? 'ok' : 'closed'}`}>{open ? 'Open' : 'Closed'}</span>
        <span className="muted">{inside.length} people inside</span>
      </div>
      <div className="panel-body">
        {biz && (
          <>
            <div className="kv-grid">
              <div><label>Balance</label><b>{money(st.accounts[biz.account].balance)}</b></div>
              <div><label>Revenue today</label><b className="pos">{money(biz.revenueToday)}</b></div>
              <div><label>Expenses today</label><b className="neg">{money(biz.expensesToday)}</b></div>
              <div><label>Customers today</label><b>{biz.customersToday}</b></div>
              {biz.inventoryMax > 0 && <div><label>Inventory</label><b>{biz.inventory}/{biz.inventoryMax}</b></div>}
              {biz.price > 0 && <div><label>{biz.kind === 'office' ? 'Billing rate' : 'Price'}</label><b>{money(biz.price)}{biz.kind === 'office' ? '/h' : ''}</b></div>}
            </div>
            {biz.history.length > 1 && (
              <>
                <h4>Balance, last {biz.history.length} days</h4>
                <Sparkline values={biz.history.map((h) => h.balance)} color="var(--accent)" />
              </>
            )}
            <h4>Staff ({biz.roles.filter((r) => r.holder !== null).length}/{biz.roles.length})</h4>
            <ul className="list rel-list">
              {biz.roles.map((r) => {
                const n = r.holder !== null ? st.npcs[r.holder] : null;
                return (
                  <li key={r.id} onClick={() => n && game.focusNpc(n.id, false)}>
                    <span className="dot" style={{ background: n ? n.color : '#d6d6dc' }} />
                    <span className="grow">{n ? n.name : <i className="muted">Vacant</i>}<small className="tag">{r.title}</small></span>
                    <span className="mini">{r.shiftStart}–{r.shiftEnd}h · {money(r.wage)}/h{n?.action?.def === 'work' && n.action.phase === 'perform' ? ' · on duty' : ''}</span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {b.unitIds.length > 0 && (
          <>
            <h4>Homes</h4>
            <ul className="list">
              {b.unitIds.map((uid) => {
                const u = st.units[uid];
                return (
                  <li key={uid} className="col">
                    <div><b>{u.name}</b> <span className="muted">· {money(u.rent)}/wk · {u.residents.length}/{u.beds} beds · {u.food} groceries</span></div>
                    <div className="names">
                      {u.residents.length ? u.residents.map((id) => <button key={id} className="name-chip" onClick={() => game.focusNpc(id, false)}><span className="dot" style={{ background: st.npcs[id].color }} />{st.npcs[id].name}</button>) : <span className="muted">Vacant</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="muted">{residents.length} residents</p>
          </>
        )}
        <h4>Occupants now</h4>
        {inside.length === 0 && <p className="muted">Nobody here right now.</p>}
        <ul className="list rel-list">
          {inside.slice(0, 30).map((n) => (
            <li key={n.id} onClick={() => game.focusNpc(n.id, false)}>
              <span className="dot" style={{ background: n.color }} />
              <span className="grow">{n.name}</span>
              <span className="mini">{actionLabel(sim, n)}</span>
            </li>
          ))}
        </ul>
        <h4>Facilities</h4>
        <p className="muted">{summarizeFacilities(game, b)}</p>
      </div>
    </div>
  );
}

function summarizeFacilities(game: Game, b: Building): string {
  const counts: Record<string, number> = {};
  for (const id of b.facilityIds) {
    const f = game.sim.state.facilities[id];
    counts[f.type] = (counts[f.type] ?? 0) + 1;
  }
  return Object.entries(counts).map(([k, v]) => `${v} ${k}${v > 1 ? 's' : ''}`).join(' · ');
}
