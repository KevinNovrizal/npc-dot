/** 2D camera: world metres → CSS pixels. */
export class Camera {
  x = 88; // world centre
  y = 58;
  zoom = 5; // px per metre
  minZoom = 1.5;
  maxZoom = 42;
  w = 1;
  h = 1;

  resize(w: number, h: number) { this.w = w; this.h = h; }
  toScreen(wx: number, wy: number): [number, number] {
    return [(wx - this.x) * this.zoom + this.w / 2, (wy - this.y) * this.zoom + this.h / 2];
  }
  toWorld(sx: number, sy: number): [number, number] {
    return [(sx - this.w / 2) / this.zoom + this.x, (sy - this.h / 2) / this.zoom + this.y];
  }
  zoomAt(sx: number, sy: number, factor: number) {
    const [wx, wy] = this.toWorld(sx, sy);
    this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));
    const [nx, ny] = this.toWorld(sx, sy);
    this.x += wx - nx; this.y += wy - ny;
  }
  pan(dx: number, dy: number) { this.x -= dx / this.zoom; this.y -= dy / this.zoom; }
  clamp(worldW: number, worldH: number) {
    this.x = Math.max(-10, Math.min(worldW + 10, this.x));
    this.y = Math.max(-10, Math.min(worldH + 10, this.y));
  }
  fit(worldW: number, worldH: number) {
    this.zoom = Math.max(this.minZoom, Math.min(this.w / (worldW + 8), this.h / (worldH + 8)));
    this.x = worldW / 2; this.y = worldH / 2;
  }
  viewRect() {
    const [x0, y0] = this.toWorld(0, 0), [x1, y1] = this.toWorld(this.w, this.h);
    return { x0: x0 - 2, y0: y0 - 2, x1: x1 + 2, y1: y1 + 2 };
  }
}
