/**
 * Plain-data world state. Everything here must stay JSON-serialisable
 * (no classes, Maps, Sets or functions) so saving is JSON.stringify(state).
 */

export type BuildingType = 'house' | 'apartment' | 'office' | 'grocery' | 'restaurant' | 'cafe' | 'park';

export type FacilityType =
  | 'bed' | 'shower' | 'toilet' | 'fridge' | 'seat' | 'sofa' | 'bookshelf'
  | 'desk' | 'shelf' | 'checkout' | 'register' | 'stove' | 'counter' | 'bench' | 'walkspot' | 'frontdesk';

export interface Rect { x: number; y: number; w: number; h: number }

export interface Furniture {
  kind: 'bed' | 'shower' | 'toilet' | 'fridge' | 'table' | 'sofa' | 'bookshelf' | 'desk' | 'shelf'
    | 'counter' | 'stove' | 'bench' | 'tree' | 'pond' | 'sink' | 'tv' | 'plant' | 'rug';
  rect: Rect; // world cells
  blocks: boolean;
}

export interface Facility {
  id: number;
  type: FacilityType;
  buildingId: number;
  unitId: number | null; // home unit (private) or null (public / business)
  x: number; // use-spot centre (metres)
  y: number;
  /** spot facing direction in radians, for small render cues */
  face: number;
  capacity: number;
  users: number[];
  /** groups seats of one table so diners can talk */
  groupId: number;
  /** staff-only spot (desk/stove/register) bound to a business role */
  staffOnly: boolean;
}

export interface WallSeg { x1: number; y1: number; x2: number; y2: number } // cell coords, axis aligned, inclusive

export interface Room { name: string; rect: Rect; floor: string }

export interface Building {
  id: number;
  name: string;
  type: BuildingType;
  rect: Rect;
  rooms: Room[];
  walls: WallSeg[];
  furniture: Furniture[];
  doors: { x: number; y: number }[]; // metres, just outside/inside entrance
  facilityIds: number[];
  unitIds: number[];
  businessId: number | null;
  open: number; // hour
  close: number;
  openDays: number[]; // weekday indices
  capacity: number;
}

export interface HomeUnit {
  id: number;
  buildingId: number;
  name: string;
  rect: Rect;
  beds: number;
  rent: number; // per week
  residents: number[];
  food: number; // grocery units in the fridge
  facilityIds: number[];
}

export interface Role {
  id: number;
  title: string;
  skill: SkillKey;
  wage: number; // per hour
  shiftStart: number; // hour
  shiftEnd: number;
  days: number[];
  facilityId: number; // assigned workstation
  holder: number | null;
  minSkill: number;
}

export type BusinessKind = 'office' | 'grocery' | 'restaurant' | 'cafe' | 'landlord';

export interface Business {
  id: number;
  name: string;
  kind: BusinessKind;
  buildingId: number | null;
  account: number;
  roles: Role[];
  inventory: number;
  inventoryMax: number;
  price: number;
  unitCost: number;
  overheadPerWeek: number;
  revenueToday: number;
  expensesToday: number;
  revenueWeek: number;
  expensesWeek: number;
  customersToday: number;
  history: { day: number; revenue: number; expenses: number; balance: number }[];
  missedPayroll: number;
}

export interface Account { id: number; name: string; balance: number; kind: 'npc' | 'business' | 'outside' }

export type SkillKey = 'office' | 'service' | 'cooking' | 'social';

export interface Personality {
  extroversion: number;
  ambition: number;
  laziness: number;
  generosity: number;
  greed: number;
  impulsiveness: number;
  discipline: number;
  aggressiveness: number;
  romance: number;
  risk: number;
}

export type NeedKey = 'hunger' | 'energy' | 'hygiene' | 'bladder' | 'social' | 'fun';
export type Needs = Record<NeedKey, number>;

export interface Relationship {
  fam: number;
  trust: number;
  aff: number;
  respect: number;
  conflict: number;
  lastMet: number;
  interactions: number;
}

export type MemoryType =
  | 'met' | 'friends' | 'close_friends' | 'argued' | 'made_up' | 'dating' | 'broke_up' | 'helped'
  | 'hired' | 'rejected' | 'fired' | 'quit' | 'promoted' | 'missed_salary'
  | 'missed_rent' | 'evicted' | 'moved_in' | 'broke' | 'goal_completed' | 'great_meal' | 'warned';

export interface Memory {
  t: number;
  type: MemoryType;
  importance: number;
  other?: number;
  building?: number;
  value?: number;
}

export type GoalType = 'findJob' | 'saveMoney' | 'makeFriends' | 'improveSkills' | 'getPromoted' | 'findHome' | 'findPartner' | 'treatYourself';

export interface Goal { type: GoalType; target: number; createdAt: number }

export interface Job {
  businessId: number;
  roleId: number;
  since: number;
  level: number;
  performance: number; // 0..100
  satisfaction: number; // 0..100
  hoursThisWeek: number;
  todayMinutes: number;
  earnedThisWeek: number;
  lateCount: number;
  absentCount: number;
  warnings: number;
}

export interface ActionInstance {
  def: string;
  phase: 'travel' | 'perform';
  facilityId: number | null;
  buildingId: number | null;
  targetNpc: number | null;
  startedAt: number;
  performStart: number;
  endAt: number; // Infinity allowed -> stored as -1 for JSON
  score: number;
  data: Record<string, number>;
}

export interface Bubble { text: string; until: number }

export interface Npc {
  id: number;
  name: string;
  age: number;
  gender: 'f' | 'm' | 'x';
  color: string;
  personality: Personality;
  needs: Needs;
  stress: number;
  mood: number;
  health: number;
  account: number;
  incomeWeek: number;
  expensesWeek: number;
  lastWeekIncome: number;
  lastWeekExpenses: number;
  job: Job | null;
  retired: boolean;
  student: boolean;
  /** weekly pension (retired) or study grant (student), paid by the outside economy */
  pension: number;
  skills: Record<SkillKey, number>;
  homeUnitId: number | null;
  rentArrears: number;
  rels: Record<number, Relationship>;
  partnerId: number | null;
  memories: Memory[];
  goals: Goal[];
  action: ActionInstance | null;
  cooldowns: Record<string, number>;
  thinkAt: number;
  x: number;
  y: number;
  px: number;
  py: number;
  path: number[]; // flat [x0,y0,x1,y1,...] metres
  pathIdx: number;
  buildingId: number | null;
  bubble: Bubble | null;
  recent: number[]; // recent event ids (feed refs)
  stats: { meals: number; chats: number; shifts: number; argues: number; nightsSlept: number; purchases: number };
}

export interface SimEvent {
  id: number;
  t: number;
  type: string;
  actors: number[];
  building: number | null;
  text: string;
  importance: number; // 0..1
  data?: Record<string, number>;
}

export interface StatSample {
  t: number;
  population: number;
  employed: number;
  unemployed: number;
  retired: number;
  homeless: number;
  avgWallet: number;
  avgWeeklyIncome: number;
  avgNeeds: Needs;
  avgMood: number;
  avgStress: number;
  chatsToday: number;
  friendships: number;
  transactionsToday: number;
  moneyFlowToday: number;
}

export interface WorldState {
  version: number;
  seed: number;
  rngState: number;
  t: number;
  width: number;
  height: number;
  buildings: Building[];
  facilities: Facility[];
  units: HomeUnit[];
  businesses: Business[];
  accounts: Account[];
  npcs: Npc[];
  events: SimEvent[]; // ring buffer tail for UI
  nextEventId: number;
  stats: StatSample[]; // hourly samples (capped)
  daily: { day: number; chats: number; transactions: number; moneyFlow: number; meals: number; hires: number; fires: number }[];
  counters: { chatsToday: number; transactionsToday: number; moneyFlowToday: number; mealsToday: number; hiresToday: number; firesToday: number };
  traffic: number[]; // per-cell footfall (decays), for heatmap overlay
  outsideAccount: number;
  landlordBusiness: number;
}
