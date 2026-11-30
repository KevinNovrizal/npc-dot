import { useEffect, useState } from 'react';
import type { Game } from '../game';
import { listSlots, type SaveMeta } from '../engine/persist/save';
import { formatStamp } from '../engine/core/clock';
import type { Overlay } from '../render/renderer';

const OVERLAYS: { id: Overlay; label: string; hint: string }[] = [
  { id: 'none', label: 'None', hint: 'Plain floor plan' },
  { id: 'traffic', label: 'Traffic', hint: 'Where people walk' },
  { id: 'occupancy', label: 'Population', hint: 'People inside buildings' },
  { id: 'economy', label: 'Economy', hint: 'Business revenue today' },
  { id: 'mood', label: 'Mood', hint: 'Dots coloured by mood' },
];

export function Menu({ game, install }: { game: Game; install: (() => void) | null }) {
  const [slots, setSlots] = useState<SaveMeta[]>([]);
  const [msg, setMsg] = useState('');
  const refresh = () => listSlots().then(setSlots).catch(() => setSlots([]));
  useEffect(() => { void refresh(); }, []);
  const slotMeta = (s: string) => slots.find((m) => m.slot === s);
  const flash = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 2500); };
  return (
    <div className="panel-body">
      <h4>Map overlay</h4>
      <div className="overlay-grid">
        {OVERLAYS.map((o) => (
          <button key={o.id} className={game.renderer.overlay === o.id ? 'active' : ''} onClick={() => game.setOverlay(o.id)}>
            <b>{o.label}</b><small>{o.hint}</small>
          </button>
        ))}
      </div>
      <h4>Save & load</h4>
      <ul className="list">
        {['autosave', 'slot1', 'slot2', 'slot3'].map((s) => {
          const m = slotMeta(s);
          return (
            <li key={s} className="slot">
              <span className="grow"><b>{s === 'autosave' ? 'Autosave' : `Slot ${s.slice(-1)}`}</b><br /><span className="mini">{m ? `${formatStamp(m.gameTime)} · ${m.population} people · ${new Date(m.savedAt).toLocaleString()}` : 'Empty'}</span></span>
              {s !== 'autosave' && <button className="btn" onClick={async () => { await game.save(s); await refresh(); flash('Saved'); }}>Save</button>}
              <button className="btn ghost" disabled={!m} onClick={async () => { flash((await game.load(s)) ? 'Loaded' : 'Load failed'); }}>Load</button>
            </li>
          );
        })}
      </ul>
      {msg && <p className="toast-inline">{msg}</p>}
      <h4>World</h4>
      <div className="row">
        <button className="btn" onClick={() => { if (confirmNew()) game.newWorld(); }}>New world</button>
        {install && <button className="btn" onClick={install}>Install app</button>}
      </div>
      <h4>How to play</h4>
      <p className="muted small">You don’t control anyone. Watch 50 residents live their lives: they decide when to sleep, eat, shop, work, chat and look for jobs on their own. Tap a dot to follow a life, tap a building to see its staff and money. Drag to pan, pinch or scroll to zoom, double‑tap to zoom in. Change speed at the top. The world autosaves every game day.</p>
    </div>
  );
}

function confirmNew(): boolean {
  try { return window.confirm('Start a new world? Unsaved progress will be lost (autosave is kept).'); } catch { return true; }
}
