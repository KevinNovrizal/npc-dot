/** Game time is measured in minutes since Monday 00:00 of day 0. Start time is set by worldgen. */
export const MIN_PER_HOUR = 60;
export const MIN_PER_DAY = 1440;
export const MIN_PER_WEEK = MIN_PER_DAY * 7;
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export function dayIndex(t: number): number {
  return Math.floor(t / MIN_PER_DAY);
}
export function weekday(t: number): number {
  return dayIndex(t) % 7;
}
export function isWeekend(t: number): boolean {
  return weekday(t) >= 5;
}
/** Fractional hour of day, 0..24 */
export function hourOfDay(t: number): number {
  return (t % MIN_PER_DAY) / MIN_PER_HOUR;
}
export function minuteOfDay(t: number): number {
  return t % MIN_PER_DAY;
}
export function formatTime(t: number): string {
  const m = Math.floor(t % MIN_PER_DAY);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
export function formatDay(t: number): string {
  return `${DAY_NAMES[weekday(t)]} · Day ${dayIndex(t) + 1}`;
}
export function formatStamp(t: number): string {
  return `D${dayIndex(t) + 1} ${formatTime(t)}`;
}
/** Is hour h (fractional) inside [open, close) with support for overnight ranges. */
export function inHours(h: number, open: number, close: number): boolean {
  if (open === close) return true;
  return open < close ? h >= open && h < close : h >= open || h < close;
}
/** Darkness 0 (day) .. 1 (deep night) for render tint. */
export function darkness(t: number): number {
  const h = hourOfDay(t);
  if (h >= 7 && h < 18) return 0;
  if (h >= 18 && h < 21) return (h - 18) / 3;
  if (h >= 5 && h < 7) return 1 - (h - 5) / 2;
  return 1;
}
