import type { Camera } from './camera';

/**
 * Unified mouse + touch input: one-finger drag pans, two-finger pinch zooms/pans,
 * wheel zooms at the cursor, double-tap zooms in, a short tap selects.
 */
export function attachInput(el: HTMLElement, cam: Camera, cb: { onTap: (x: number, y: number) => void; onInteract: () => void }) {
  const pts = new Map<number, { x: number; y: number }>();
  let moved = 0;
  let downAt = 0;
  let lastTap = 0;
  let pinchDist = 0;
  let pinchMid = { x: 0, y: 0 };

  const local = (e: PointerEvent | WheelEvent) => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pinchState = () => {
    const [a, b] = [...pts.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  const down = (e: PointerEvent) => {
    el.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, local(e));
    if (pts.size === 1) { moved = 0; downAt = performance.now(); }
    if (pts.size === 2) { const s = pinchState(); pinchDist = s.d; pinchMid = s.m; moved = 99; }
  };
  const move = (e: PointerEvent) => {
    const prev = pts.get(e.pointerId);
    if (!prev) return;
    const p = local(e);
    if (pts.size === 1) {
      const dx = p.x - prev.x, dy = p.y - prev.y;
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 6) { cam.pan(dx, dy); cb.onInteract(); }
      pts.set(e.pointerId, p);
    } else if (pts.size === 2) {
      pts.set(e.pointerId, p);
      const s = pinchState();
      if (pinchDist > 0) cam.zoomAt(s.m.x, s.m.y, s.d / pinchDist);
      cam.pan(s.m.x - pinchMid.x, s.m.y - pinchMid.y);
      pinchDist = s.d; pinchMid = s.m;
      cb.onInteract();
    }
  };
  const up = (e: PointerEvent) => {
    const p = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    if (!p || pts.size > 0) { if (pts.size === 1) moved = 99; return; }
    if (moved <= 6 && performance.now() - downAt < 450) {
      const now = performance.now();
      if (now - lastTap < 280) { cam.zoomAt(p.x, p.y, 1.8); cb.onInteract(); lastTap = 0; return; }
      lastTap = now;
      cb.onTap(p.x, p.y);
    }
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = local(e);
    cam.zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015));
    cb.onInteract();
  };

  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', wheel, { passive: false });
  return () => {
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    el.removeEventListener('wheel', wheel);
  };
}
