import { useEffect, useRef, useState } from 'react';
import { Game, SPEEDS } from '../game';
import { formatDay, formatTime, hourOfDay } from '../engine/core/clock';
import { useGameTick } from './hooks';
import { Icon } from './icons';
import { NpcPanel } from './NpcPanel';
import { BuildingPanel } from './BuildingPanel';
import { Dashboard } from './Dashboard';
import { Feed } from './Feed';
import { People } from './People';
import { Menu } from './Menu';

type TabId = 'feed' | 'people' | 'stats' | 'menu';

interface BIPEvent extends Event { prompt: () => Promise<void> }

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [tab, setTab] = useState<TabId | null>(null);
  const [installEvt, setInstallEvt] = useState<BIPEvent | null>(null);
  useGameTick(game);

  useEffect(() => {
    const g = new Game(canvasRef.current!);
    (window as unknown as { dots: Game }).dots = g; // handy for debugging / e2e
    g.start();
    setGame(g);
    void g.load('autosave').catch(() => false);
    const onBip = (e: Event) => { e.preventDefault(); setInstallEvt(e as BIPEvent); };
    window.addEventListener('beforeinstallprompt', onBip);
    return () => { g.stop(); window.removeEventListener('beforeinstallprompt', onBip); };
  }, []);

  const sel = game?.selection;
  const hasSel = !!sel && sel.kind !== null && sel.id !== null;
  const sheetOpen = hasSel || tab !== null;
  const st = game?.sim.state;
  const h = st ? hourOfDay(st.t) : 12;
  if (game) game.focusOffsetY = sheetOpen && window.innerWidth < 980 ? window.innerHeight * 0.27 : 0;

  return (
    <div className={`app ${sheetOpen ? 'sheet-open' : ''}`}>
      <canvas ref={canvasRef} className="world" />
      {game && st && (
        <>
          <header className="topbar">
            <div className="clock">
              <span className="sun">{h >= 6 && h < 19 ? '☀' : '☾'}</span>
              <div>
                <div className="time">{formatTime(st.t)}</div>
                <div className="day">{formatDay(st.t)}</div>
              </div>
            </div>
            <div className="speeds" role="group" aria-label="Simulation speed">
              <button className={`spd ${game.speed === 0 ? 'active' : ''}`} onClick={() => game.togglePause()} aria-label="Pause">{game.speed === 0 ? <Icon.play /> : <Icon.pause />}</button>
              {SPEEDS.slice(1).map((s) => (
                <button key={s} className={`spd ${game.speed === s ? 'active' : ''}`} onClick={() => game.setSpeed(s)}>{s}×</button>
              ))}
            </div>
            <div className="pop" title="Population">
              <Icon.people /> {st.npcs.length}
            </div>
          </header>

          <div className="map-ctrl">
            <button onClick={() => game.zoom(1.35)} aria-label="Zoom in"><Icon.plus /></button>
            <button onClick={() => game.zoom(1 / 1.35)} aria-label="Zoom out"><Icon.minus /></button>
            <button onClick={() => game.fit()} aria-label="Fit map"><Icon.fit /></button>
            <button className={game.renderer.overlay !== 'none' ? 'on' : ''} onClick={() => setTab('menu')} aria-label="Overlays"><Icon.layers /></button>
          </div>

          {game.speed === 0 && <div className="paused-badge">Paused</div>}

          <section className={`sheet ${sheetOpen ? 'open' : ''}`}>
            <div className="grip" onClick={() => { game.select(null, null); setTab(null); }} />
            {hasSel && sel!.kind === 'npc' && <NpcPanel key={sel!.id} game={game} npc={st.npcs[sel!.id!]} onClose={() => game.select(null, null)} />}
            {hasSel && sel!.kind === 'building' && <BuildingPanel key={sel!.id} game={game} b={st.buildings[sel!.id!]} onClose={() => game.select(null, null)} />}
            {!hasSel && tab && (
              <div className="panel">
                <div className="panel-head">
                  <div className="head-text"><div className="title">{tab === 'feed' ? 'Event feed' : tab === 'people' ? 'Residents' : tab === 'stats' ? 'Population dashboard' : 'Menu'}</div></div>
                  <button className="icon-btn" onClick={() => setTab(null)} aria-label="Close"><Icon.close /></button>
                </div>
                {tab === 'feed' && <Feed game={game} />}
                {tab === 'people' && <People game={game} />}
                {tab === 'stats' && <Dashboard game={game} />}
                {tab === 'menu' && <Menu game={game} install={installEvt ? () => { void installEvt.prompt(); setInstallEvt(null); } : null} />}
              </div>
            )}
          </section>

          <nav className="tabbar">
            {([['feed', 'Feed', Icon.feed], ['people', 'People', Icon.people], ['stats', 'Stats', Icon.stats], ['menu', 'Menu', Icon.menu]] as const).map(([id, label, I]) => (
              <button key={id} className={tab === id && !hasSel ? 'active' : ''} onClick={() => { game.select(null, null); setTab(tab === id && !hasSel ? null : id); }}>
                <I /><span>{label}</span>
              </button>
            ))}
          </nav>
        </>
      )}
    </div>
  );
}
