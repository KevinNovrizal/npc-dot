const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export const Icon = {
  pause: () => <svg viewBox="0 0 24 24" width="18" height="18"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" /><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" /></svg>,
  play: () => <svg viewBox="0 0 24 24" width="18" height="18"><path d="M7 5l12 7-12 7z" fill="currentColor" /></svg>,
  plus: () => <svg viewBox="0 0 24 24" width="20" height="20" {...P}><path d="M12 5v14M5 12h14" /></svg>,
  minus: () => <svg viewBox="0 0 24 24" width="20" height="20" {...P}><path d="M5 12h14" /></svg>,
  fit: () => <svg viewBox="0 0 24 24" width="20" height="20" {...P}><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>,
  layers: () => <svg viewBox="0 0 24 24" width="20" height="20" {...P}><path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" /></svg>,
  feed: () => <svg viewBox="0 0 24 24" width="20" height="20" {...P}><path d="M5 6h14M5 12h14M5 18h9" /></svg>,
  people: () => <svg viewBox="0 0 24 24" width="20" height="20" {...P}><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.4" /><path d="M3 19c0-3 3-5 6-5s6 2 6 5M15 15c3 0 6 1.5 6 4" /></svg>,
  stats: () => <svg viewBox="0 0 24 24" width="20" height="20" {...P}><path d="M5 19V11M12 19V5M19 19v-6" /></svg>,
  menu: () => <svg viewBox="0 0 24 24" width="20" height="20" {...P}><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" /></svg>,
  close: () => <svg viewBox="0 0 24 24" width="18" height="18" {...P}><path d="M6 6l12 12M18 6L6 18" /></svg>,
  target: () => <svg viewBox="0 0 24 24" width="18" height="18" {...P}><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2" fill="currentColor" /></svg>,
};
