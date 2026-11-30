# DOTS — Architecture

## 1. Layers
```
src/engine   pure TypeScript simulation. No DOM, no React. Runs headless in tests.
  core/      rng, clock, ids, event bus
  world/     map generation, buildings, facilities, nav grid, A*, spatial hash
  npc/       NPC data model, generation, needs, relationships, memory, goals
  ai/        utility brain + one module per action (ai/actions/*.ts)
  economy/   ledger, businesses, payroll, rent, restocking
  systems/   stats, social proximity (greets), work evaluation, housing
  persist/   serialise / deserialise + IndexedDB slots
  sim.ts     Simulation: owns WorldState, fixed-step loop, scheduler
src/render   Canvas renderer, camera, input (touch/mouse). Reads engine state.
src/ui       React HUD and panels. Polls a snapshot at ~4 Hz. Never renders NPCs.
```
Dependency direction: `ui → render → engine`. The engine never imports upward.

## 2. State model
`WorldState` is **plain JSON-able data** (arrays and records, no class
instances, no Maps). Saving is `JSON.stringify(state)`; loading rebuilds only the
derived caches (nav grid, spatial hash, path cache, lookup indices).

Entities are stored in arrays indexed by numeric id (`state.npcs[id]`,
`state.facilities[id]`, `state.buildings[id]`), giving O(1) lookup and
cache-friendly iteration — a simple entity store that scales to thousands.

## 3. Time and scheduling
- Fixed simulation step `STEP = 0.1` game minutes (6 game seconds).
- Real time → game time: `gameMinutes += realSeconds × speed`.
  The main loop runs as many fixed steps as accumulated (capped per frame).
- Rendering is decoupled: positions are interpolated between the previous
  and the current step (`px,py → x,y`) using the accumulator fraction, so
  movement is smooth at any FPS and any speed.
- Tiered work per step:
  - every step: movement of walking NPCs, action progress
  - every 1 game minute: need decay, action per-minute effects, proximity greets
  - on demand: brain decisions (action finished/failed, urgent need, think timer)
    with a per-step **decision budget** so thousands of NPCs spread their thinking
  - hourly: stats sample, business restock checks
  - daily / weekly: goals refresh, performance review, rent, payroll, autosave
- **LOD**: NPCs outside the camera viewport skip separation steering and are
  integrated in larger strides; all their needs, money, work and events are
  still processed normally. Nobody freezes off-screen.

## 4. Navigation
- 1 m grid (`176 × 116` cells) rasterised from walls, furniture, trees, pond.
- A* (8-neighbour, no corner cutting) with a binary heap, then line-of-sight
  string pulling for natural paths.
- LRU path cache keyed by start/goal cell — trips mostly start and end at
  facility spots, so hit rates are high.
- Spatial hash (4 m buckets) rebuilt each minute for proximity queries
  (greets, chat partners, crowd separation, tap selection).
- Unreachable / closed / full destinations fail the action → re-decide.

## 5. AI
Utility AI with Sims-style need "advertisements":
`score = Σ wₙ·(u(vₙ) − u(vₙ+gainₙ)) × personality × time-of-day
         + goal bonus + memory bias − money penalty − distance penalty`
with `u(v) = ((100−v)/100)²·100`. Softmax-like weighted pick among the top 3
with seeded randomness. Commitment: current action gets inertia, interruption
only for higher-priority actions or critical needs; per-action cooldowns.
See NPC_SYSTEM.md for action definitions.

## 6. Events
`EventBus` with typed `SimEvent { id, t, type, actors[], building?, data,
importance }`. Subscribers: memory system (importance ≥ threshold stored per
actor), stats counters, UI feed ring buffer (last 300). Relationship changes
are applied by actions and also emitted as events.

## 7. Economy
`ledger.transfer(from, to, amount, reason)` is the only way money moves; it
refuses overdrafts unless `allowDebt`. Accounts: NPCs, businesses, landlord,
`OUTSIDE`. Invariant: Σ balances constant (unit-tested).

## 8. Rendering
- Static layer (floors, streets, walls, furniture, trees) is rebuilt into
  batched `Path2D` objects grouped by style once; drawn each frame with the
  camera transform (one fill/stroke per style = batched draw calls).
- Dynamic layer: dots (batched per colour), selection ring, speech bubbles,
  path preview of selected NPC, overlays (traffic heatmap, occupancy).
- Day/night tint and lit interiors.
- Camera: pan, pinch, wheel, double-tap zoom, follow selected NPC.

## 9. Persistence
IndexedDB database `dots`, store `saves`, keys `autosave`, `slot1..3`.
Autosave each game day and on page hide. Versioned save schema.

## 10. PWA
`manifest.webmanifest` + hand-written service worker (cache-first for built
assets, network-first for `index.html`) → installable and offline-capable.
Vite `base: './'` so it can be hosted under any path (GitHub Pages).

## 11. Testing strategy
- Unit (Vitest, headless engine): RNG determinism, clock, A* never crosses
  blocked cells, ledger conservation, need decay, brain picks food when
  starving, save/load round-trip.
- Simulation soak tests: run 7–14 game days headless with 50 and 500 NPCs;
  assert no exceptions, no NaN, money conserved, NPCs slept/ate/worked,
  salaries were paid, relationships formed, step time budget.
- E2E smoke (Playwright, Chromium mobile viewport): app boots, canvas draws,
  time advances, tapping an NPC opens the inspector, save/load works.

## 12. Scaling path
Worker-thread simulation with transferable position buffers, struct-of-arrays
for hot fields (x, y, needs), hierarchical nav (building portals), and
statistical simulation of distant districts.
