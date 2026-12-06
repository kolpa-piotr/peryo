const S = { fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;

export const IconToday = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" {...S} aria-hidden="true"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" /></svg>
);
export const IconCalendar = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" {...S} aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="4" /><path d="M8 3v4M16 3v4M4 10h16" /></svg>
);
export const IconPlus = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" {...S} stroke-width="2.8" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
);
export const IconInsights = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" {...S} aria-hidden="true"><path d="M4 17l5-5 4 3 7-8" /></svg>
);
export const IconYou = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" {...S} aria-hidden="true"><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c1.2-3.6 4-5.2 7-5.2s5.8 1.6 7 5.2" /></svg>
);
export const IconChevron = ({ left }: { left?: boolean }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" {...S} aria-hidden="true"><path d={left ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} /></svg>
);
export const IconEgg = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#93A9C6" /><circle cx="12" cy="12" r="4.5" fill="#FFFFFF" /></svg>
);

export function Drops({ n }: { n: number }) {
  if (n === 0) return <span class="drops" aria-hidden="true">–</span>;
  if (n === 1) return <span class="drops" aria-hidden="true"><i class="spot" /></span>;
  return <span class="drops" aria-hidden="true">{Array.from({ length: n - 1 }, (_, i) => <i key={i} />)}</span>;
}
