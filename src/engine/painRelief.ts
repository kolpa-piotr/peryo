/** Pain & relief statistics — computed in code, shown as charts. No advice, no medicine suggestions. */
import { addDays, type ISODate } from '../lib/dates';
import type { DayLog, Dose, ReliefTried } from '../data/types';
import type { Product } from '../data/products';
import type { Period } from './predict';

export interface CrampDay { day: number; avg: number; n: number }

/** Average cramps (0–10) on period days 1–7 across logged (non-seeded) periods. */
export function crampsByPeriodDay(periods: Period[], days: Map<ISODate, DayLog>, maxDay = 7): { byDay: CrampDay[]; periodsUsed: number } {
  const sums = Array.from({ length: maxDay }, () => ({ s: 0, n: 0 }));
  let used = 0;
  for (const p of periods) {
    if (p.seeded) continue;
    let any = false;
    for (let k = 0; k < maxDay; k++) {
      const c = days.get(addDays(p.start, k))?.cramps;
      if (c !== undefined) { sums[k].s += c; sums[k].n++; any = true; }
    }
    if (any) used++;
  }
  const byDay = sums.map((x, k) => ({ day: k + 1, avg: x.n ? Math.round((x.s / x.n) * 10) / 10 : 0, n: x.n })).filter((x) => x.n > 0);
  return { byDay, periodsUsed: used };
}

export interface HelpedBar { key: string; label: string; score: number; times: number }

const SCORE = { yes: 1, partly: 0.5, no: 0 } as const;

/**
 * How often each thing she tried helped: relief methods from the check-in (the day's "did it help" counts for
 * every method tried that day) and painkiller products from "did it help" on each dose.
 */
export function whatHelped(days: Iterable<DayLog>, doses: Dose[], products: Product[], labels: Record<ReliefTried, string>): HelpedBar[] {
  const acc = new Map<string, { label: string; s: number; n: number }>();
  const add = (key: string, label: string, v: keyof typeof SCORE) => {
    const a = acc.get(key) ?? { label, s: 0, n: 0 };
    a.s += SCORE[v]; a.n++; acc.set(key, a);
  };
  for (const d of days) {
    if (!d.reliefHelped || !d.reliefTried?.length) continue;
    for (const m of d.reliefTried) {
      if (m === 'painkiller' && doses.some((x) => x.date === d.date && x.helped)) continue; // the dose rating is more specific
      add(m, labels[m], d.reliefHelped);
    }
  }
  for (const x of doses) {
    if (!x.helped) continue;
    const p = products.find((pp) => pp.id === x.productId);
    if (p) add(`pk:${p.id}`, p.name, x.helped);
  }
  return [...acc.entries()]
    .map(([key, a]) => ({ key, label: a.label, score: Math.round((a.s / a.n) * 100) / 100, times: a.n }))
    .sort((a, b) => b.score - a.score || b.times - a.times);
}
