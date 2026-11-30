import { Simulation, STEP } from './engine/sim';
import { Renderer, type Overlay } from './render/renderer';
import { attachInput } from './render/input';
import { loadFromSlot, saveToSlot } from './engine/persist/save';

export const SPEEDS = [0, 1, 3, 10, 30] as const;
const MAX_STEPS_PER_FRAME = 700;

export interface Selection { kind: 'npc' | 'building' | null; id: number | null }

/**
 * Glue between the headless simulation, the canvas renderer and the React UI.
 * Owns the real-time loop: game minutes accumulate from real time × speed and are consumed in fixed steps.
 */
export class Game {
  sim: Simulation;
  renderer: Renderer;
  speed = 1;
  private lastSpeed = 1;
  private acc = 0;
  private raf = 0;
  private lastFrame = 0;
  private listeners = new Set<() => void>();
  private uiTimer = 0;
  private detach: () => void = () => {};
  selection: Selection = { kind: null, id: null };
  follow = false;
  /** screen-px offset so a followed NPC stays visible above the mobile bottom sheet */
  focusOffsetY = 0;
  fps = 0;
  lastAutosave = 0;

  constructor(canvas: HTMLCanvasElement, sim?: Simulation) {
    this.sim = sim ?? Simulation.create({ seed: Math.floor(Math.random() * 1e9), population: 50 });
    this.renderer = new Renderer(canvas, this.sim);
    this.renderer.resize();
    this.renderer.cam.fit(this.sim.state.width, this.sim.state.height);
    this.renderer.cam.zoom *= 1.6;
    this.detach = attachInput(canvas, this.renderer.cam, {
      onTap: (x, y) => this.tap(x, y),
      onInteract: () => { this.follow = false; },
    });
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onHide);
  }

  private onResize = () => this.renderer.resize();
  private onHide = () => { if (document.visibilityState === 'hidden') void this.save('autosave'); };

  start() {
    this.lastFrame = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      this.fps = this.fps * 0.9 + (1 / Math.max(0.001, dt)) * 0.1;
      this.tick(dt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.detach();
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onHide);
  }

  private tick(dt: number) {
    const sim = this.sim;
    sim.view = this.renderer.cam.viewRect();
    this.acc += dt * this.speed; // 1× = 1 game minute per real second
    let steps = 0;
    while (this.acc >= STEP && steps < MAX_STEPS_PER_FRAME) { sim.step(); this.acc -= STEP; steps++; }
    if (steps >= MAX_STEPS_PER_FRAME) this.acc = 0;
    const alpha = this.speed === 0 ? 1 : Math.min(1, this.acc / STEP);
    if (this.follow && this.selection.kind === 'npc' && this.selection.id !== null) {
      const n = sim.state.npcs[this.selection.id];
      const [x, y] = this.renderer.npcPos(n, alpha);
      const cam = this.renderer.cam;
      const ty = y + this.focusOffsetY / cam.zoom;
      cam.x += (x - cam.x) * 0.15; cam.y += (ty - cam.y) * 0.15;
    }
    this.renderer.cam.clamp(sim.state.width, sim.state.height);
    this.renderer.draw(alpha);
    this.uiTimer += dt;
    if (this.uiTimer > 0.25) { this.uiTimer = 0; this.notify(); }
    // autosave once per game day
    if (sim.t - this.lastAutosave > 1440) { this.lastAutosave = sim.t; void this.save('autosave'); }
  }

  tap(x: number, y: number) {
    const hit = this.renderer.pick(x, y, 1);
    if (hit.npc !== null) this.select('npc', hit.npc);
    else if (hit.building !== null) this.select('building', hit.building);
    else this.select(null, null);
  }

  select(kind: Selection['kind'], id: number | null) {
    this.selection = { kind, id };
    this.renderer.selectedNpc = kind === 'npc' ? id : null;
    this.renderer.selectedBuilding = kind === 'building' ? id : null;
    if (kind !== 'npc') this.follow = false;
    this.notify();
  }

  focusNpc(id: number, follow = true) {
    this.select('npc', id);
    const n = this.sim.state.npcs[id];
    const cam = this.renderer.cam;
    cam.zoom = Math.max(cam.zoom, 9);
    cam.x = n.x; cam.y = n.y + this.focusOffsetY / cam.zoom;
    this.follow = follow;
  }

  focusBuilding(id: number) {
    this.select('building', id);
    const b = this.sim.state.buildings[id];
    const cam = this.renderer.cam;
    cam.x = b.rect.x + b.rect.w / 2; cam.y = b.rect.y + b.rect.h / 2;
    cam.zoom = Math.max(cam.zoom, Math.min(14, (cam.w * 0.8) / b.rect.w));
  }

  setSpeed(s: number) { if (s > 0) this.lastSpeed = s; this.speed = s; this.notify(); }
  togglePause() { this.setSpeed(this.speed === 0 ? this.lastSpeed : 0); }
  setOverlay(o: Overlay) { this.renderer.overlay = o; this.notify(); }
  zoom(f: number) { const c = this.renderer.cam; c.zoomAt(c.w / 2, c.h / 2, f); this.notify(); }
  fit() { const c = this.renderer.cam; c.fit(this.sim.state.width, this.sim.state.height); this.follow = false; }

  async save(slot: string) {
    try { return await saveToSlot(slot, this.sim.state); } catch (e) { console.warn('save failed', e); return null; }
  }

  async load(slot: string): Promise<boolean> {
    const state = await loadFromSlot(slot);
    if (!state) return false;
    this.replaceSim(new Simulation(state));
    return true;
  }

  newWorld(seed = Math.floor(Math.random() * 1e9), population = 50) {
    this.replaceSim(Simulation.create({ seed, population }));
  }

  private replaceSim(sim: Simulation) {
    this.sim = sim;
    this.renderer.setSim(sim);
    this.lastAutosave = sim.t;
    this.select(null, null);
  }

  subscribe(fn: () => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private notify() { for (const l of this.listeners) l(); }
}
