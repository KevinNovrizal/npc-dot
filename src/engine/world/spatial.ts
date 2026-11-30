/** Uniform-grid spatial hash using intrusive linked lists (no allocation on rebuild). */
export class SpatialHash {
  readonly cell: number;
  readonly cols: number;
  readonly rows: number;
  private head: Int32Array;
  private next: Int32Array;

  constructor(width: number, height: number, cell = 4, capacity = 1024) {
    this.cell = cell;
    this.cols = Math.ceil(width / cell);
    this.rows = Math.ceil(height / cell);
    this.head = new Int32Array(this.cols * this.rows).fill(-1);
    this.next = new Int32Array(capacity).fill(-1);
  }

  rebuild(items: { id: number; x: number; y: number }[]) {
    if (this.next.length < items.length) this.next = new Int32Array(items.length * 2).fill(-1);
    this.head.fill(-1);
    for (const it of items) {
      const b = this.bucket(it.x, it.y);
      this.next[it.id] = this.head[b];
      this.head[b] = it.id;
    }
  }

  private bucket(x: number, y: number): number {
    const cx = Math.min(this.cols - 1, Math.max(0, Math.floor(x / this.cell)));
    const cy = Math.min(this.rows - 1, Math.max(0, Math.floor(y / this.cell)));
    return cy * this.cols + cx;
  }

  /** Calls fn for every id whose bucket intersects the circle's bounding box. Caller checks exact distance. */
  query(x: number, y: number, r: number, fn: (id: number) => void) {
    const x0 = Math.max(0, Math.floor((x - r) / this.cell)), x1 = Math.min(this.cols - 1, Math.floor((x + r) / this.cell));
    const y0 = Math.max(0, Math.floor((y - r) / this.cell)), y1 = Math.min(this.rows - 1, Math.floor((y + r) / this.cell));
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++)
        for (let id = this.head[cy * this.cols + cx]; id !== -1; id = this.next[id]) fn(id);
  }
}
