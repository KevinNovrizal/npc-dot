# DOTS — NPC System

## 1. Data model (`src/engine/npc/types.ts`)
```ts
Npc {
  id, name, age, gender: 'f'|'m'|'x', color
  personality: { extroversion, ambition, laziness, generosity, greed,
                 impulsiveness, discipline, aggressiveness, romance, risk }  // 0..1
  needs: { hunger, energy, hygiene, bladder, social, fun }                    // 0..100 (100 = satisfied)
  stress, health, mood                                                        // 0..100
  wallet (ledger account), weeklyIncome, weeklyExpenses, debt
  job: { businessId, roleId, title, wage, level, performance, satisfaction,
         hoursThisWeek, lateCount } | null
  retired, skills: { office, service, cooking, social }                       // 0..100
  homeUnitId | null, rentArrears
  rels: Record<npcId, { fam, trust, aff, respect, conflict, lastMet, label }>
  partnerId | null
  memories: Memory[]   // capped, importance-ranked
  goals: Goal[]
  action: ActionInstance | null, lastActions, cooldowns
  x, y, px, py, path, pathIdx, buildingId (where they are), facilityId
  stats: counters (meals, chats, shifts, …)
}
Memory { t, type, importance 0..1, other?, building?, value? }
Goal   { type, target?, progress, createdAt }
```
Personality is sampled from correlated normal-ish distributions (e.g.
discipline ↔ laziness negatively correlated) with a seeded RNG.

## 2. Needs
| Need | Decay/hour | Restored by |
|---|---|---|
| hunger | 6 | eat at home (groceries), restaurant, cafe snack |
| energy | 4.5 (6 at work) | sleep (bed 13/h, bench 7/h), sofa rest, coffee |
| hygiene | 3 | shower |
| bladder | 9 | toilet (home, office, restaurant, cafe, park) |
| social | 2.5–5 (extroversion) | chat, work with others, eating together |
| fun | 3.5 | relax on sofa, park walk, cafe, chatting, reading (ambitious) |
Derived **mood** = weighted needs − stress. **Stress** rises with critical
needs, unemployment, low money, arguments, rent arrears; falls with rest,
fun, friends.

## 3. Brain (Utility AI, `src/engine/ai/brain.ts`)
1. Triggered when: action done/failed, a need < 15, think timer (20–45 min),
   or a relevant event (shift starting, invited to chat).
2. Each action module enumerates **candidates** (action + target facility /
   building / person) that pass **preconditions** (open, capacity, money,
   home access, job, cooldown).
3. **Score** = need advertisement gain × personality multipliers × time of day
   + goal bonus + memory bias − cost penalty (scaled by thrift / money left)
   − travel penalty (path length).
4. Current action gets **inertia** (×1.35); switching requires beating it and
   the current action being interruptible (priority rules: emergency bladder >
   work obligations > everything else).
5. Pick among top 3 with probability ∝ score² (seeded randomness →
   deterministic replays).

## 4. Action modules (`src/engine/ai/actions/`)
Each module implements `ActionDef`:
```ts
{ id, label, category, interruptible, priority,
  candidates(npc, ctx) → Candidate[]            // preconditions + target selection
  score(npc, cand, ctx) → number
  duration(npc, cand, ctx) → minutes | 'untilDone'
  onStart(npc, inst, ctx) → boolean              // pay, reserve, may fail
  perMinute(npc, inst, ctx)                      // effects over time
  isDone?(npc, inst, ctx), failIf?(npc, inst, ctx)
  onEnd(npc, inst, ctx, reason) }               // release, events, memories
```
Phases handled by the executor: `travel → perform → done/failed`.

| Module | Category | Target | Notes |
|---|---|---|---|
| sleep | survival | home bed / park bench (homeless) | night bonus, until energy ≥ 95 or wake hour |
| nap (rest) | survival | home sofa | small energy + fun |
| eatHome | survival | home table seat | consumes 1 household grocery |
| eatOut | survival/social | restaurant seat | pays restaurant, inventory −1 |
| coffee | leisure | cafe seat | pays cafe, energy/fun/social |
| shower | survival | home shower | |
| toilet | survival | nearest accessible toilet | emergency priority |
| buyGroceries | economic | grocery shelf → checkout | buys 5–10 units, household stock |
| work | work | assigned desk/counter/stove | shift obligation, performance |
| findJob | work | business front desk | apply; hire depends on vacancy, funds, skill, memories |
| chat | social | nearby available NPC | target must accept; may become argue/flirt |
| hangOut | leisure | park bench / walk spot | fun + chance to meet |
| relax | leisure | home sofa | fun |
| study | leisure/goal | bookshelf | skills, ambition-driven |
| findHome | housing | vacant unit | homeless & can afford deposit |
| wander | fallback | random nearby walkable spot | |

Automatic systems (not walking actions): rent payment, payroll, pensions,
quitting (decided at weekly review), performance reviews, eviction.

## 5. Relationships (`npc/relationships.ts`)
Directional: A's view of B. Dimensions 0..100 (conflict 0..100).
Labels: `stranger < acquaintance (fam ≥ 15) < friend (aff ≥ 35, fam ≥ 30) <
close friend (aff ≥ 65)`, `rival (conflict ≥ 45)`, `partner`.
Interactions: greet (+fam small), chat (+fam, ±aff by compatibility),
argue (+conflict, −trust), apologise (−conflict), flirt (+aff, partner if
mutual), work together (+fam, +respect).
Compatibility = 1 − |Δextroversion|·0.4 − |Δaggression|·0.3 + shared job bonus.

## 6. Memory (`npc/memory.ts`)
Structured events only — no transcripts. Stored when event importance ≥ 0.3
for that actor. Cap 40; when full, the lowest `importance × recency` is
dropped. Memories feed back: argued-with → avoid chatting with them;
fired-by → avoid applying there; helped/friends → prefer them.

## 7. Goals (`npc/goals.ts`)
Refreshed daily from state + personality: `findJob`, `saveMoney(target)`,
`makeFriends(n)`, `improveSkills`, `getPromoted`, `findHome`, `findPartner`,
`treatYourself`. Goals add score bonuses to related actions and emit
`goal_completed` events.

## 8. Dialogue
Template lines chosen by context: greeting by relationship label, chat by
topic (work, weather/time, food, money worries, hobbies), argument by
cause, flirt, apology. Lines appear as speech bubbles and in the feed for
important events.
