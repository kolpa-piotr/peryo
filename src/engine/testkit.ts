/**
 * Synthetic histories for the golden set. Only used by tests.
 * build() makes cycles of the given lengths with full daily check-ins (so patterns are eligible),
 * then `on` lets each test add symptoms on specific cycle days.
 */
import { addDays, type ISODate } from '../lib/dates';
import type { DayLog } from '../data/types';

export interface CycleSpec { length: number; period?: number }

export interface History {
  days: Map<ISODate, DayLog>;
  starts: ISODate[];
  /** start of the ongoing (last) cycle */
  last: ISODate;
  /** add fields to cycle `i` (0-based) on cycle day `day` (1-based; negative = days before the next period) */
  on: (i: number, day: number, patch: Partial<DayLog>) => History;
  /** the date of cycle i, day d (same convention as on) */
  date: (i: number, day: number) => ISODate;
}

export function build(start: ISODate, cycles: (number | CycleSpec)[], opts: { checkIns?: boolean } = {}): History {
  const specs = cycles.map((c) => (typeof c === 'number' ? { length: c } : c));
  const days = new Map<ISODate, DayLog>();
  const starts: ISODate[] = [];
  let s = start;
  const checkIns = opts.checkIns ?? true;
  for (const spec of [...specs, { length: 0 }]) {
    starts.push(s);
    const period = (spec as CycleSpec).period ?? 5;
    for (let k = 0; k < Math.max(spec.length, period); k++) {
      const d = addDays(s, k);
      const log: DayLog = { date: d };
      if (k < period) log.flow = k === 0 ? 'heavy' : 'medium';
      if (checkIns) { log.checkInDone = true; log.mood = { irritability: 1, low: 1, anxiety: 1, swings: 1 }; log.breasts = 'none'; log.skin = 'clear'; }
      if (spec.length === 0 && k >= period) break;
      days.set(d, log);
    }
    s = addDays(s, spec.length);
  }
  const lengths = specs.map((c) => c.length);
  const date = (i: number, day: number): ISODate =>
    day > 0 ? addDays(starts[i], day - 1) : addDays(starts[i], lengths[i] + day);
  const h: History = {
    days, starts, last: starts[starts.length - 1], date,
    on(i, day, patch) {
      const d = date(i, day);
      const prev = days.get(d) ?? { date: d };
      days.set(d, { ...prev, ...patch, mood: patch.mood ? { ...(prev.mood ?? {}), ...patch.mood } : prev.mood });
      return h;
    },
  };
  return h;
}
