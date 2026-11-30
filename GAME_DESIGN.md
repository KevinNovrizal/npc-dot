# DOTS — A Living World · Game Design Document

## 1. Pitch
A minimalist, top-down floor-plan town where every dot is a person with a life.
Dots wake up, shower, commute, work, shop, eat, chat, make friends, fall out,
lose jobs, miss rent and recover — on their own. The player watches, inspects
and (in later milestones) shapes the world by building and changing it.
It is a **society simulator**, not a clicker, tycoon or RPG.

Platform: browser, installable as a **mobile PWA** (touch first, desktop works too).

## 2. Pillars
1. **Real systems, not theatre.** Every dot you see moving is executing a
   decision made by its utility AI, toward a real facility, for a real need.
   Money moves through a ledger. Nothing in the feed or dashboard is faked.
2. **Individuals.** Personality numbers change decisions; memories change
   relationships; goals change priorities. Two dots in the same situation act
   differently.
3. **Readable minimalism.** Architectural floor-plan look: light floors, thin
   dark walls, flat furniture, coloured dots. No pixel art, no perspective.
4. **Observation is the game (MVP).** Tap anyone, follow them, read their day.

## 3. Visual language
- Viewed straight from above, flat vector shapes on a Canvas.
- Outdoor plaza/sidewalk: warm light grey. Streets: slightly darker with dashed
  lane marks. Park: soft green with round tree canopies and a pond.
- Building floors are tinted per type (homes cream, office cool blue-grey,
  grocery mint, restaurant/cafe peach). Walls are 0.35 m dark slate strokes.
- Furniture: rounded rectangles in muted tones (beds, desks, shelves, tables).
- Dots: 0.7 m circles with a white outline, coloured per person. A short tail
  shows heading while walking. Small speech bubbles when talking.
- Night: a cool blue tint over the world; lit building interiors glow warm.
- UI: white translucent cards, 12–14 px type, soft shadows, one accent colour.

## 4. The player
MVP: an observer with full camera control (pan, pinch/wheel zoom, follow),
time control (pause, 1×, 3×, 10×, 30×), inspection panels, overlays,
dashboard, event feed and save/load.
Later: build/modify mode (place buildings, set prices, wages, rent, policies).

## 5. World (MVP map, 176 × 116 m)
| Area | Contents |
|---|---|
| North-west | 8 houses (3 beds, bedroom, bathroom, kitchen/living) |
| South-west | 2 apartment blocks × 8 units (2 beds each) on a corridor |
| North-east | Office (20 desks, break room, restrooms), Cafe, Restaurant |
| South-east | Grocery store, Park with benches, trees, pond, restroom |
| Centre | Pedestrian streets crossing in a plaza |

Every building has entrances, interior walls with door gaps and functional
facilities (beds → sleep, showers → hygiene, desks → work, shelves/checkouts →
buy, tables → eat & talk, benches → rest & talk, sofas → relax, bookshelves →
study).

## 6. Time
1 game minute per real second at 1×. Speeds 1×, 3×, 10×, 30× (a day in 48 s).
7-day weeks (Mon–Sun). Offices work Mon–Fri 09–17. Shops and food places work
in two daily shifts. Rent due every Monday 00:00, salaries paid Friday 18:00.

## 7. Life loop of a dot
Needs decay → utility AI scores candidate actions (needs, personality, goals,
money, time, distance, opening hours, relationships, memories) → dot commits
to the best action → walks there with A* pathfinding → performs it for a
duration with per-minute effects → completes, fails, or gets interrupted →
events are emitted → memories, relationships, stats and the feed update.

## 8. Economy (closed ledger)
Money only moves by `transfer(from, to, amount, reason)`.
Accounts: every NPC, every business, the landlord, and one explicit external
account **Outside Economy** (clients who buy office services, wholesale
suppliers, utilities, pension fund). The total of all accounts is invariant,
which tests verify. Businesses earn revenue, pay wages, restock inventory and
overhead; they can run low on funds and miss payroll.

## 9. Social
Directional relationship records (familiarity, trust, affection, respect,
conflict) form a graph. Greets happen when acquaintances pass; conversations
happen at social places and work; arguments come from aggression, stress and
conflict; apologies repair. Labels emerge: stranger → acquaintance → friend →
close friend, rival, partner.

## 10. Emergent story examples the MVP supports
- An introvert with low savings who keeps eating at home, gets promoted, then
  finally treats themself at the bistro.
- An aggressive coworker argues at lunch, the pair become rivals, and one of
  them avoids the break room afterward.
- An unemployed dot runs out of money, misses rent twice, is evicted, sleeps on
  a park bench, finds a job at the cafe and rents a vacant apartment.

## 11. MVP scope
See ROADMAP.md — milestones M0–M6 cover the 22 MVP items in the brief.
Out of scope for MVP: building mode, ageing/births/deaths, property purchase,
business founding, vehicles, multi-floor buildings, LLM dialogue.
