/**
 * Forecasts — computed in code from her own history, never by AI (the AI only explains them).
 *
 *  - forecastCycles: the next N periods and estimated fertile windows. Uncertainty grows with distance
 *    (σ·√k), and confidence fades: the first keeps today's confidence, the second drops a level, later ones are low. [I]
 *  - outlook: for each of the next days, how often each symptom showed up on the matching day of her past
 *    cycles. Early-cycle days are matched by cycle day; later days by days before the next period, because the
 *    second half of the cycle is the steadier one (luteal phase ~12 days) [S Bull 2019, I alignment].
 *    A chance needs at least 2 past cycles with a log on that day.
 *  - planner: groups days into "usually easier" and "keep it light" from those chances. [I]
 */
import { addDays, diffDays, type ISODate } from '../lib/dates';
import type { DayLog } from '../data/types';
import type { Confidence, Cycle, Prediction } from './predict';
import { lutealLength } from './predict';
import { isLogged } from './patterns';
import { eggDiscomfortHistory } from './prep';

export interface CycleForecast {
  k: number; // 1 = next period
  start: ISODate; // most likely
  rangeStart: ISODate;
  rangeEnd: ISODate;
  periodEnd: ISODate;
  /** estimates for the cycle that begins with this period */
  eggRelease?: ISODate;
  fertileStart?: ISODate;
  fertileEnd?: ISODate;
  confidence: Confidence;
  /** she's already late: no real date for this one — draw it as a faint "any day" guess, never as a firm period */
  open?: boolean;
}

const DOWN: Record<Confidence, Confidence> = { high: 'medium', medium: 'low', low: 'low' };

export function forecastCycles(p: Prediction, today: ISODate, n = 6): CycleForecast[] {
  if (p.status !== 'ok' || !p.lastStart || !p.nextStart || !p.rangeStart || !p.rangeEnd) return [];
  const mu = p.cycleLength;
  const L = lutealLength(mu);
  const out: CycleForecast[] = [];
  // If she is already late, the next period is "any day now": anchor later cycles on tomorrow
  const firstCenter = p.lateByDays ? addDays(today, 1) : p.nextStart;
  for (let k = 1; k <= n; k++) {
    const start = k === 1 ? firstCenter : addDays(firstCenter, Math.round((k - 1) * mu));
    const half = Math.max(1, Math.round(p.sigma * Math.sqrt(k)));
    const rangeStart = k === 1 && !p.lateByDays ? p.rangeStart : addDays(start, -half);
    const rangeEnd = k === 1 && !p.lateByDays ? p.rangeEnd : addDays(start, half);
    // Late → Peryo doesn't know when it comes, so nothing after it is better than low confidence [I]
    const conf: Confidence = p.lateByDays ? 'low' : k === 1 ? p.confidence : k === 2 ? DOWN[p.confidence] : 'low';
    const f: CycleForecast = { k, start, rangeStart, rangeEnd, periodEnd: addDays(start, p.periodLength - 1), confidence: conf };
    if (k === 1 && p.lateByDays) f.open = true;
    if (!p.hideFertility) {
      // the fertile window of the cycle that starts with this period
      const egg = addDays(start, Math.round(mu) - L);
      const widen = conf === 'low' ? 2 : conf === 'medium' ? 1 : 0;
      f.eggRelease = egg;
      f.fertileStart = addDays(egg, -5 - widen);
      f.fertileEnd = addDays(egg, 1 + widen);
    }
    out.push(f);
  }
  return out;
}

/* ── Symptom outlook ─────────────────────────────────────────────────────── */

export type OutlookSymptom = 'cramps' | 'lower_back' | 'headache' | 'breasts' | 'mood_low' | 'irritability' | 'anxiety' | 'acne' | 'legs' | 'heavy';

const TESTS: Record<OutlookSymptom, (d: DayLog) => boolean> = {
  cramps: (d) => (d.cramps ?? 0) >= 3,
  lower_back: (d) => !!d.otherPain?.includes('lower_back'),
  headache: (d) => !!(d.otherPain?.includes('headache') || d.otherPain?.includes('migraine')),
  breasts: (d) => d.breasts === 'tender' || d.breasts === 'swollen',
  mood_low: (d) => (d.mood?.low ?? 0) >= 4,
  irritability: (d) => (d.mood?.irritability ?? 0) >= 4,
  anxiety: (d) => (d.mood?.anxiety ?? 0) >= 4,
  acne: (d) => d.skin === 'acne',
  legs: (d) => !!d.otherPain?.includes('legs'),
  heavy: (d) => d.flow === 'heavy' || !!d.heavySigns?.length,
};
export const OUTLOOK_SYMPTOMS = Object.keys(TESTS) as OutlookSymptom[];
/** symptoms that make a day "keep it light" when likely */
const TOUGH: OutlookSymptom[] = ['cramps', 'lower_back', 'headache', 'mood_low', 'irritability', 'anxiety', 'heavy'];

export interface Chance { symptom: OutlookSymptom; hits: number; of: number; p: number }

export interface OutlookDay {
  date: ISODate;
  cycleDay: number;
  daysToNext: number;
  phase?: 'period' | 'before' | 'egg' | 'after';
  /** estimated period day (also when phases are hidden) */
  isPeriod: boolean;
  /** estimated fertile day / egg release (never shown on hormonal contraception) */
  fertile: boolean;
  egg: boolean;
  /** the day after egg release: the egg travels down the tube and lives up to about a day [S Wilcox 1995] */
  wander: boolean;
  /** the day before, of and after egg release: twinges are common; 'yours' when she logged them before */
  twinge?: 'yours' | 'common';
  chances: Chance[]; // every symptom with enough data, highest first
  coverage: number; // past cycles with a log on the matching day
}

/** The matching date in a past cycle for a future day. */
function alignedDay(c: Cycle, cycleDay: number, daysToNext: number): ISODate | undefined {
  if (cycleDay <= 10) return cycleDay - 1 < c.length ? addDays(c.start, cycleDay - 1) : undefined;
  if (daysToNext >= 1 && daysToNext <= c.length - 10) return addDays(c.start, c.length - daysToNext);
  return undefined;
}

export function outlook(p: Prediction, days: Map<ISODate, DayLog>, today: ISODate, horizon = 30): OutlookDay[] {
  if (p.status !== 'ok' || !p.lastStart) return [];
  const fc = forecastCycles(p, today, Math.max(4, Math.ceil(horizon / Math.max(p.cycleLength, 10)) + 2));
  const fertileDays = new Set<ISODate>();
  const eggDays = new Set<ISODate>();
  const wanderDays = new Set<ISODate>();
  const addRange = (a?: ISODate, b?: ISODate) => { if (a && b) for (let d = a; d <= b; d = addDays(d, 1)) fertileDays.add(d); };
  if (!p.hideFertility) {
    addRange(p.fertileStart, p.fertileEnd);
    if (p.eggRelease) eggDays.add(p.eggRelease);
    for (const f of fc) { addRange(f.fertileStart, f.fertileEnd); if (f.eggRelease) eggDays.add(f.eggRelease); }
    for (const e of eggDays) wanderDays.add(addDays(e, 1));
  }
  const twingeKind: 'yours' | 'common' = eggDiscomfortHistory(p, days).hits >= 1 ? 'yours' : 'common';
  const twingeDays = new Set<ISODate>();
  for (const e of eggDays) for (let k = -1; k <= 1; k++) twingeDays.add(addDays(e, k));
  const past = p.cycles.filter((c) => !c.missedLogSuspect).slice(-6);
  const L = lutealLength(p.cycleLength);
  const starts = [p.lastStart, ...fc.map((f) => f.start)];
  const out: OutlookDay[] = [];
  for (let i = 0; i < horizon; i++) {
    const date = addDays(today, i);
    let idx = 0;
    while (idx + 1 < starts.length && starts[idx + 1] <= date) idx++;
    const cycleStart = starts[idx];
    const next = starts[idx + 1] ?? addDays(cycleStart, Math.round(p.cycleLength));
    const cycleDay = diffDays(cycleStart, date) + 1;
    const daysToNext = diffDays(date, next);
    let phase: OutlookDay['phase'];
    if (!p.hideFertility) {
      const ov = addDays(next, -L);
      if (cycleDay <= p.periodLength) phase = 'period';
      else if (date < addDays(ov, -2)) phase = 'before';
      else if (date <= addDays(ov, 1)) phase = 'egg';
      else phase = 'after';
    }
    const matched = past.map((c) => alignedDay(c, cycleDay, daysToNext)).filter((d): d is ISODate => !!d)
      .map((d) => days.get(d)).filter((d): d is DayLog => isLogged(d));
    const chances: Chance[] = [];
    if (matched.length >= 2) {
      for (const s of OUTLOOK_SYMPTOMS) {
        const hits = matched.filter(TESTS[s]).length;
        chances.push({ symptom: s, hits, of: matched.length, p: Math.round((hits / matched.length) * 100) / 100 });
      }
      chances.sort((a, b) => b.p - a.p);
    }
    const isPeriod = cycleDay <= p.periodLength;
    out.push({ date, cycleDay, daysToNext, phase, isPeriod, fertile: fertileDays.has(date), egg: eggDays.has(date), wander: !eggDays.has(date) && wanderDays.has(date), twinge: twingeDays.has(date) ? twingeKind : undefined, chances, coverage: matched.length });
  }
  return out;
}

/* ── Planner ─────────────────────────────────────────────────────────────── */

export type DayKind = 'easier' | 'light' | 'mixed' | 'unknown';

export interface PlanRange { kind: DayKind; from: ISODate; to: ISODate; why: OutlookSymptom[] }

export function classify(d: OutlookDay): { kind: DayKind; why: OutlookSymptom[] } {
  if (d.coverage < 2) return { kind: 'unknown', why: [] };
  const tough = d.chances.filter((c) => TOUGH.includes(c.symptom) && c.p >= 0.6).map((c) => c.symptom);
  if (tough.length) return { kind: 'light', why: tough };
  const max = Math.max(0, ...d.chances.filter((c) => TOUGH.includes(c.symptom)).map((c) => c.p));
  if (max <= 0.2 && d.phase !== 'period') return { kind: 'easier', why: [] };
  return { kind: 'mixed', why: [] };
}

export function planner(days: OutlookDay[]): PlanRange[] {
  const out: PlanRange[] = [];
  for (const d of days) {
    const { kind, why } = classify(d);
    const last = out[out.length - 1];
    if (last && last.kind === kind && diffDays(last.to, d.date) === 1) {
      last.to = d.date;
      for (const w of why) if (!last.why.includes(w)) last.why.push(w);
    } else out.push({ kind, from: d.date, to: d.date, why: [...why] });
  }
  return out;
}

/** The most likely symptoms for one day (for the Today card). */
export function likely(d: OutlookDay | undefined, min = 0.5): Chance[] {
  if (!d) return [];
  return d.chances.filter((c) => c.p >= min && c.hits >= 2).slice(0, 3);
}
