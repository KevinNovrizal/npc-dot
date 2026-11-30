import type { Building, BuildingType, Facility, FacilityType, Furniture, HomeUnit, WorldState } from '../types';

export type Side = 'n' | 's' | 'e' | 'w';

/**
 * Helper for authoring buildings in local cell coordinates.
 * Walls are rasterised to cells (a wall cell blocks navigation); door gaps are left open.
 * An optional vertical flip lets one template serve units facing either side of a corridor.
 */
export class BuildingBuilder {
  b: Building;
  ox: number;
  oy: number;
  flipH = 0; // height of the region being flipped (0 = no flip)
  flipY0 = 0;

  constructor(private world: WorldState, type: BuildingType, name: string, x: number, y: number, w: number, h: number) {
    this.ox = x;
    this.oy = y;
    this.b = {
      id: world.buildings.length, name, type, rect: { x, y, w, h }, rooms: [], walls: [], furniture: [], doors: [],
      facilityIds: [], unitIds: [], businessId: null, open: 0, close: 24, openDays: [0, 1, 2, 3, 4, 5, 6], capacity: 0,
    };
    world.buildings.push(this.b);
  }

  /** Map a local y (with optional flip inside a sub-region) to world y. */
  private Y(ly: number, h = 1): number {
    if (!this.flipH) return this.oy + ly;
    const rel = ly - this.flipY0;
    return this.oy + this.flipY0 + (this.flipH - 1 - rel - (h - 1));
  }
  private X(lx: number): number {
    return this.ox + lx;
  }

  withFlip(y0: number, h: number, fn: () => void) {
    this.flipY0 = y0; this.flipH = h;
    fn();
    this.flipH = 0; this.flipY0 = 0;
  }

  /** Axis-aligned wall in local cells, inclusive, with gap ranges along its axis (local coords). */
  wall(x1: number, y1: number, x2: number, y2: number, gaps: [number, number][] = []) {
    const horiz = y1 === y2;
    const a0 = horiz ? Math.min(x1, x2) : Math.min(y1, y2);
    const a1 = horiz ? Math.max(x1, x2) : Math.max(y1, y2);
    let segStart: number | null = null;
    const push = (s: number, e: number) => {
      if (horiz) {
        const wy = this.Y(y1);
        this.b.walls.push({ x1: this.X(s), y1: wy, x2: this.X(e), y2: wy });
      } else {
        const ya = this.Y(s), yb = this.Y(e);
        this.b.walls.push({ x1: this.X(x1), y1: Math.min(ya, yb), x2: this.X(x1), y2: Math.max(ya, yb) });
      }
    };
    for (let a = a0; a <= a1; a++) {
      const inGap = gaps.some(([g0, g1]) => a >= g0 && a <= g1);
      if (!inGap && segStart === null) segStart = a;
      if ((inGap || a === a1) && segStart !== null) {
        push(segStart, inGap ? a - 1 : a);
        segStart = null;
      }
    }
  }

  /** Border walls of a local rect with door gaps; records door points just outside each gap. */
  border(lx: number, ly: number, w: number, h: number, doors: { side: Side; from: number; to: number }[] = [], entrance = true) {
    const gapsFor = (s: Side) => doors.filter((d) => d.side === s).map((d) => [d.from, d.to] as [number, number]);
    this.wall(lx, ly, lx + w - 1, ly, gapsFor('n'));
    this.wall(lx, ly + h - 1, lx + w - 1, ly + h - 1, gapsFor('s'));
    this.wall(lx, ly, lx, ly + h - 1, gapsFor('w'));
    this.wall(lx + w - 1, ly, lx + w - 1, ly + h - 1, gapsFor('e'));
    for (const d of doors) {
      if (this.flipH || !entrance) break; // inner unit doors are not building entrances
      const mid = (d.from + d.to + 1) / 2;
      if (d.side === 'n') this.b.doors.push({ x: this.X(mid), y: this.Y(ly) - 0.5 });
      if (d.side === 's') this.b.doors.push({ x: this.X(mid), y: this.Y(ly + h - 1) + 1.5 });
      if (d.side === 'w') this.b.doors.push({ x: this.X(lx) - 0.5, y: this.Y(ly) + mid });
      if (d.side === 'e') this.b.doors.push({ x: this.X(lx + w - 1) + 1.5, y: this.Y(ly) + mid });
    }
  }

  room(name: string, lx: number, ly: number, w: number, h: number, floor: string) {
    this.b.rooms.push({ name, floor, rect: { x: this.X(lx), y: this.Y(ly, h), w, h } });
  }

  furn(kind: Furniture['kind'], lx: number, ly: number, w: number, h: number, blocks = true) {
    this.b.furniture.push({ kind, blocks, rect: { x: this.X(lx), y: this.Y(ly, h), w, h } });
  }

  fac(type: FacilityType, lx: number, ly: number, opts: { unit?: HomeUnit | null; capacity?: number; group?: number; staff?: boolean; face?: number } = {}): Facility {
    const f: Facility = {
      id: this.world.facilities.length, type, buildingId: this.b.id, unitId: opts.unit ? opts.unit.id : null,
      x: this.X(lx) + 0.5, y: this.Y(ly) + 0.5, face: opts.face ?? 0, capacity: opts.capacity ?? 1, users: [],
      groupId: opts.group ?? -1, staffOnly: !!opts.staff,
    };
    this.world.facilities.push(f);
    this.b.facilityIds.push(f.id);
    if (opts.unit) opts.unit.facilityIds.push(f.id);
    return f;
  }

  unit(name: string, lx: number, ly: number, w: number, h: number, beds: number, rent: number): HomeUnit {
    const u: HomeUnit = { id: this.world.units.length, buildingId: this.b.id, name, rect: { x: this.X(lx), y: this.Y(ly, h), w, h }, beds, rent, residents: [], food: 0, facilityIds: [] };
    this.world.units.push(u);
    this.b.unitIds.push(u.id);
    return u;
  }

  hours(open: number, close: number, days = [0, 1, 2, 3, 4, 5, 6]) {
    this.b.open = open; this.b.close = close; this.b.openDays = days;
  }
}

let groupCounter = 1;
export function newGroup(): number {
  return groupCounter++;
}
export function resetGroups() {
  groupCounter = 1;
}
