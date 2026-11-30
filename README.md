# DOTS — A Living World

A minimalist, top‑down floor‑plan life simulation. 50 autonomous dots live their own lives: they sleep, shower, commute, work shifts, shop for groceries, eat out, chat, make friends, argue, fall in love, get hired, promoted or fired, and pay rent — all decided by a utility AI, with money flowing through a closed ledger.

Installable on phones as a PWA (open the site → browser menu → *Add to Home screen* / *Install app*).

## Run
```bash
npm install
npm run dev      # http://localhost:5173
npm test         # engine unit tests + 8-day soak + 500-NPC perf check
npm run build    # production build in dist/
```

## Controls
- Drag to pan, pinch / scroll to zoom, double‑tap to zoom in
- Tap a dot → life inspector (needs, money, job, goals, personality, relationships, memories); ◎ follows them
- Tap a building → staff, inventory, money, occupants, homes
- Top bar: pause, 1× / 3× / 10× / 30×
- Feed · People · Stats (population dashboard) · Menu (overlays, save/load slots, new world)

## Docs
- [GAME_DESIGN.md](GAME_DESIGN.md) — vision, pillars, world, economy
- [ARCHITECTURE.md](ARCHITECTURE.md) — engine layers, scheduling, nav, rendering, persistence, tests
- [NPC_SYSTEM.md](NPC_SYSTEM.md) — data model, needs, brain, action modules, relationships, memory, goals
- [ROADMAP.md](ROADMAP.md) — milestones and what comes next

## INTI (game kedua)
Folder [`inti/`](inti/) berisi game terpisah tentang NPC yang belajar, membelah diri dan menulis kodenya sendiri. Lihat [inti/README.md](inti/README.md).
