import { hash } from './rng';
import { OBJ_TYPES, type ObjType } from './world';

export type ItemKind = 'bahan' | 'makanan' | 'alat' | 'ilmu';
export interface ItemDef {
  id: string;
  name: string;
  kind: ItemKind;
  tier: number;
  hue: number;
  base?: boolean;
  food?: number;
  toolFor?: ObjType;
  power?: number;
  from?: [string, string];
}

export const BASE_ITEMS: ItemDef[] = [
  { id: 'kayu', name: 'Kayu', kind: 'bahan', tier: 0, hue: 30, base: true, power: 1 },
  { id: 'batu', name: 'Batu', kind: 'bahan', tier: 0, hue: 220, base: true, power: 1 },
  { id: 'serat', name: 'Serat', kind: 'bahan', tier: 0, hue: 90, base: true, power: 0 },
  { id: 'buah', name: 'Buah', kind: 'makanan', tier: 0, hue: 355, base: true, food: 30 },
  { id: 'liat', name: 'Liat', kind: 'bahan', tier: 0, hue: 18, base: true, power: 1 },
  { id: 'kristal', name: 'Kristal', kind: 'ilmu', tier: 0, hue: 275, base: true },
];

const SYL = ['ka', 'ri', 'mo', 'lu', 'sa', 'te', 'no', 'vi', 'ra', 'ze', 'pu', 'ki', 'la', 'do', 'me', 'ta', 'gu', 'si', 'ba', 'ne'];

export const pairKey = (a: string, b: string) => (a < b ? `${a}+${b}` : `${b}+${a}`);

export function initItems(): Record<string, ItemDef> {
  const r: Record<string, ItemDef> = {};
  for (const d of BASE_ITEMS) r[d.id] = { ...d };
  return r;
}

/**
 * Procedural alchemy: the result of combining two items is a pure function of the world
 * seed and the two inputs. Results can be combined again, so the tree of discoveries has
 * no hand-written end.
 */
export function combine(items: Record<string, ItemDef>, seed: number, a: string, b: string): ItemDef | null {
  const A = items[a], B = items[b];
  if (!A || !B) return null;
  const key = pairKey(a, b);
  const h = hash(key, seed);
  if (h % 100 < 33) return null;
  const id = 'i' + h.toString(36);
  if (items[id]) return items[id];
  const tier = Math.max(A.tier, B.tier) + 1;
  const hasFood = A.kind === 'makanan' || B.kind === 'makanan';
  const hasMind = A.kind === 'ilmu' || B.kind === 'ilmu';
  const roll = (h >>> 8) % 100;
  let kind: ItemKind;
  if (hasMind) kind = roll < 40 ? 'ilmu' : roll < 65 ? 'alat' : roll < 90 ? 'bahan' : 'makanan';
  else if (hasFood) kind = roll < 50 ? 'makanan' : roll < 70 ? 'alat' : roll < 85 ? 'bahan' : 'ilmu';
  else kind = roll < 40 ? 'alat' : roll < 80 ? 'bahan' : 'ilmu';
  const ns = 2 + ((h >>> 16) % 2);
  let name = '';
  for (let i = 0; i < ns; i++) name += SYL[(h >>> (i * 5 + 3)) % SYL.length];
  name = name[0].toUpperCase() + name.slice(1);
  const def: ItemDef = { id, name, kind, tier, hue: (h >>> 4) % 360, from: [a, b] };
  if (kind === 'makanan') def.food = 30 + tier * 18;
  if (kind === 'alat') { def.toolFor = OBJ_TYPES[(h >>> 12) % OBJ_TYPES.length]; def.power = tier; }
  if (kind === 'bahan') def.power = tier + 1;
  items[id] = def;
  return def;
}

export function describe(d: ItemDef): string {
  switch (d.kind) {
    case 'alat': return `alat · ${d.toolFor ? labelObj(d.toolFor) : ''} +${d.power}`;
    case 'makanan': return `makanan · +${d.food}`;
    case 'bahan': return `bahan · kuat ${d.power}`;
    case 'ilmu': return d.base ? 'bahan ilmu' : 'gulungan ilmu';
  }
}

function labelObj(t: ObjType): string {
  return { tree: 'pohon', rock: 'batu', reed: 'serat', bush: 'buah', clay: 'liat', crystal: 'kristal' }[t];
}
