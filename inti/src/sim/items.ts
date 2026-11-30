import { hash } from './rng';
import { OBJ_TYPES, type ObjType } from './world';

/**
 * Every item is a vector of physical properties. Combining two items mixes their properties
 * through a reaction that depends only on the world seed and the inputs, so what an item *is*
 * (food, tool, material, device, scroll) emerges from its properties rather than a fixed list,
 * and results can be combined again forever.
 */
export const PROPS = ['keras', 'gizi', 'tajam', 'panas', 'cahaya', 'energi'] as const;
export type Prop = (typeof PROPS)[number];
export type Props = Record<Prop, number>;
export type ItemKind = 'bahan' | 'makanan' | 'alat' | 'ilmu' | 'perangkat' | 'senjata';

export interface ItemDef {
  id: string;
  name: string;
  kind: ItemKind;
  tier: number;
  hue: number;
  props: Props;
  base?: boolean;
  food?: number;
  toolFor?: ObjType;
  power?: number;
  from?: [string, string];
  /** who first invented it (a tribe), if not Inti */
  by?: string;
}

const P = (o: Partial<Props>): Props => ({ keras: 0, gizi: 0, tajam: 0, panas: 0, cahaya: 0, energi: 0, ...o });

export const BASE_ITEMS: ItemDef[] = [
  { id: 'kayu', name: 'Kayu', kind: 'bahan', tier: 0, hue: 30, base: true, power: 1, props: P({ keras: 2, panas: 2 }) },
  { id: 'batu', name: 'Batu', kind: 'bahan', tier: 0, hue: 220, base: true, power: 2, props: P({ keras: 3, tajam: 2 }) },
  { id: 'serat', name: 'Serat', kind: 'bahan', tier: 0, hue: 90, base: true, power: 0, props: P({ keras: 1, tajam: 2 }) },
  { id: 'buah', name: 'Buah', kind: 'makanan', tier: 0, hue: 355, base: true, food: 30, props: P({ gizi: 3, energi: 2 }) },
  { id: 'liat', name: 'Liat', kind: 'bahan', tier: 0, hue: 18, base: true, power: 1, props: P({ keras: 2, panas: 1 }) },
  { id: 'kristal', name: 'Kristal', kind: 'ilmu', tier: 0, hue: 275, base: true, props: P({ cahaya: 4, energi: 3 }) },
];
/** Things that only come from animals. They are not known until Inti hunts or keeps animals. */
export const ANIMAL_ITEMS: ItemDef[] = [
  { id: 'daging', name: 'Daging', kind: 'makanan', tier: 0, hue: 5, base: true, food: 35, props: P({ gizi: 4, energi: 2 }) },
  { id: 'kulit', name: 'Kulit', kind: 'bahan', tier: 0, hue: 28, base: true, power: 1, props: P({ keras: 2, panas: 2 }) },
  { id: 'tulang', name: 'Tulang', kind: 'bahan', tier: 0, hue: 45, base: true, power: 1, props: P({ keras: 3, tajam: 3 }) },
  { id: 'susu', name: 'Susu', kind: 'makanan', tier: 0, hue: 50, base: true, food: 25, props: P({ gizi: 3, energi: 1 }) },
  { id: 'telur', name: 'Telur', kind: 'makanan', tier: 0, hue: 40, base: true, food: 25, props: P({ gizi: 3, keras: 1 }) },
  { id: 'wol', name: 'Wol', kind: 'bahan', tier: 0, hue: 60, base: true, power: 0, props: P({ keras: 1, panas: 3 }) },
];

const SYL = ['ka', 'ri', 'mo', 'lu', 'sa', 'te', 'no', 'vi', 'ra', 'ze', 'pu', 'ki', 'la', 'do', 'me', 'ta', 'gu', 'si', 'ba', 'ne'];

export const pairKey = (a: string, b: string) => (a < b ? `${a}+${b}` : `${b}+${a}`);

export function initItems(): Record<string, ItemDef> {
  const r: Record<string, ItemDef> = {};
  for (const d of [...BASE_ITEMS, ...ANIMAL_ITEMS]) r[d.id] = { ...d, props: { ...d.props } };
  return r;
}

export function classify(props: Props): ItemKind {
  const top = [...PROPS].sort((a, b) => props[b] - props[a]);
  const d = top[0];
  if (props.cahaya + props.energi >= 7 && props.cahaya >= 3 && props.energi >= 3 && props.cahaya + props.energi > props.keras + props.gizi) return 'ilmu';
  if (d === 'gizi') return 'makanan';
  if (d === 'tajam') return props.tajam >= 4 && props.keras >= props.tajam * 0.5 ? 'senjata' : 'alat';
  if (d === 'cahaya' || d === 'energi') return 'perangkat';
  if (d === 'panas') return props.gizi > 0 ? 'makanan' : 'perangkat';
  return 'bahan';
}

export function combine(items: Record<string, ItemDef>, seed: number, a: string, b: string): ItemDef | null {
  const A = items[a], B = items[b];
  if (!A || !B) return null;
  const key = pairKey(a, b);
  const h = hash(key, seed);
  if (h % 100 < 28) return null;
  const id = 'i' + h.toString(36);
  if (items[id]) return items[id];
  const props = P({});
  for (const p of PROPS) props[p] = (A.props[p] || 0) + (B.props[p] || 0);
  // reaction: one property turns into another, and one is amplified
  const from = PROPS[(h >>> 7) % PROPS.length], to = PROPS[(h >>> 11) % PROPS.length];
  if (from !== to) { const moved = Math.floor(props[from] * 0.6); props[from] -= moved; props[to] += moved; }
  const amp = PROPS[(h >>> 15) % PROPS.length];
  props[amp] = Math.round(props[amp] * (1 + ((h >>> 19) % 4) * 0.25));
  for (const p of PROPS) props[p] = Math.min(60, Math.round(props[p] * 0.85));
  const tier = Math.max(A.tier, B.tier) + 1;
  const kind = classify(props);
  const ns = 2 + ((h >>> 16) % 2);
  let name = '';
  for (let i = 0; i < ns; i++) name += SYL[(h >>> (i * 5 + 3)) % SYL.length];
  name = name[0].toUpperCase() + name.slice(1);
  const def: ItemDef = { id, name, kind, tier, hue: (h >>> 4) % 360, props, from: [a, b] };
  if (kind === 'makanan') def.food = Math.min(100, 10 * props.gizi + 3 * props.panas);
  if (kind === 'alat') { def.toolFor = OBJ_TYPES[(h >>> 12) % OBJ_TYPES.length]; def.power = Math.max(1, Math.round(props.tajam / 2)); }
  if (kind === 'senjata') def.power = Math.max(1, Math.round(props.tajam + props.keras / 2 + props.energi / 2));
  if (kind === 'bahan') def.power = Math.max(1, Math.round(props.keras / 2));
  items[id] = def;
  return def;
}

const OBJ_LABEL: Record<ObjType, string> = { tree: 'pohon', rock: 'batu', reed: 'serat', bush: 'buah', clay: 'liat', crystal: 'kristal' };

export function propText(d: ItemDef): string {
  return PROPS.filter((p) => d.props[p] > 0).map((p) => `${p} ${d.props[p]}`).join(', ');
}

export function describe(d: ItemDef): string {
  switch (d.kind) {
    case 'senjata': return `senjata kekuatan ${d.power}`;
    case 'alat': return `alat ${d.toolFor ? OBJ_LABEL[d.toolFor] : ''} +${d.power}`;
    case 'makanan': return `makanan +${d.food}`;
    case 'bahan': return `bahan kuat ${d.power}`;
    case 'ilmu': return d.base ? 'sumber ilmu' : 'gulungan ilmu';
    case 'perangkat': return deviceText(d);
  }
}

/** What an installed device does is derived from its properties. */
export function deviceEffects(d: ItemDef) {
  return {
    light: d.props.cahaya >= 2 ? Math.min(8, 1 + Math.floor(d.props.cahaya / 2)) : 0,
    speed: d.props.energi >= 2 ? Math.min(1.5, d.props.energi * 0.12) : 0,
    food: d.props.gizi >= 2 || d.props.panas >= 4 ? Math.min(4, Math.floor((d.props.gizi + d.props.panas / 2) / 2)) : 0,
    radius: 2 + Math.min(4, Math.floor((d.props.cahaya + d.props.energi) / 4)),
    trap: d.props.tajam >= 4 ? Math.min(10, d.props.tajam + d.props.keras) : 0,
  };
}
export function deviceText(d: ItemDef): string {
  const e = deviceEffects(d);
  const parts: string[] = [];
  if (e.light) parts.push('menerangi');
  if (e.speed) parts.push('mempercepat kerja');
  if (e.food) parts.push('menghasilkan makanan');
  if (e.trap) parts.push('jerat hewan');
  return `perangkat${parts.length ? ': ' + parts.join(', ') : ''}`;
}
