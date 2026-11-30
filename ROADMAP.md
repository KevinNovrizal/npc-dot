# DOTS — Roadmap

Status legend: ✅ done · 🔜 next · ⏳ later

## MVP milestones
| # | Milestone | Covers MVP items | Verify by |
|---|---|---|---|
| ✅ M0 | Project setup: Vite + React + TS + Vitest, docs, PWA shell | — | `npm run build`, tests run |
| ✅ M1 | World + clock + renderer: floor-plan map, buildings, facilities, nav grid, camera (pan/zoom/touch), day/night, speed controls | 1, 16, 17 | screenshot, nav tests |
| ✅ M2 | NPCs: generation, identity, personality, needs, utility brain, action executor, A* movement, sleep/eat/shower/toilet at home | 2–8 | soak test: dots sleep at night, eat, no wall crossing |
| ✅ M3 | Economy: ledger, office/grocery/restaurant/cafe businesses, jobs & shifts, salary, purchasing, rent, restocking, findJob | 9–13 | money conservation test, payroll test |
| ✅ M4 | Social + memory + events: relationship graph, greets, chats, friends, arguments, memory, goals, event bus → feed | 14, 15, 20 | soak: friendships form, memories capped |
| ✅ M5 | UI: NPC inspector, building inspector, dashboard, event feed, overlays, follow camera, save/load (IndexedDB) | 18–22 | E2E smoke on mobile viewport |
| 🔜 M6 | Polish + PWA install + deploy (GitHub Pages), 500-NPC perf check | — | Lighthouse installable, perf numbers |

## After MVP
- ⏳ Build mode: place/remove buildings, edit prices, wages, rent.
- ⏳ Business lifecycle: bankruptcy/closure, NPC-founded businesses.
- ⏳ Housing market: moving for better homes, buying property, mortgages.
- ⏳ Families: partners moving in, children, ageing, life stages.
- ⏳ More jobs and career ladders; schools/education.
- ⏳ Weather and seasons affecting behaviour.
- ⏳ Simulation in a Web Worker; struct-of-arrays hot data; 2,000+ NPCs.
- ⏳ District-level statistical simulation for very large maps.
- ⏳ Native wrapper (Capacitor) for Play Store distribution.
