/**
 * Symptom patterns by cycle phase — an adaptation of C-PASS (Eisenlohr-Moul et al., PMC5205545) [S],
 * with the tag adaptation from the rule set [I]:
 *  - compare the 7 days before the period (days −7..−1) with cycle days 4–10;
 *  - each window needs ≥3 of 7 days logged;
 *  - tags: elevated when the premenstrual rate is ≥30 percentage points above the reference rate,
 *    with ≥2 symptom days before the period;
 *  - mood items (1–6): (pre mean − post mean) / (highest rating ever used − 1) ≥ 30 %, pre max ≥4,
 *    post max ≤3, ≥2 severe (≥4) premenstrual days;
 *  - consistent = elevated in ≥2 cycles and ≥2/3 of eligible cycles; emerging = elevated in 1;
 *  - only completed cycles; patterns need ≥2 eligible cycles; at most 3 cards.
 */
import { addDays, type ISODate } from '../lib/dates';
import { MOOD_ITEMS, type DayLog, type MoodItem, type SexLog } from '../data/types';
import { lutealLength, type Cycle } from './predict';

export type TagSymptom = 'cramps' | 'lower_back' | 'headache' | 'legs' | 'breasts' | 'acne';
export type Symptom = TagSymptom | `mood_${MoodItem}`;

const TAGS: Record<TagSymptom, (d: DayLog) => boolean> = {
  cramps: (d) => (d.cramps ?? 0) >= 3,
  lower_back: (d) => !!d.otherPain?.includes('lower_back'),
  headache: (d) => !!(d.otherPain?.includes('headache') || d.otherPain?.includes('migraine')),
  legs: (d) => !!d.otherPain?.includes('legs'),
  breasts: (d) => d.breasts === 'tender' || d.breasts === 'swollen',
  acne: (d) => d.skin === 'acne',
};

/** A day counts as "logged" when she checked in or recorded any symptom field. */
export function isLogged(d: DayLog | undefined): boolean {
  if (!d) return false;
  return !!(d.checkInDone || d.cramps !== undefined || d.otherPain || d.breasts || d.skin || d.mood || d.discharge);
}

export interface Windows {
  cycle: Cycle;
  nextStart: ISODate;
  pre: DayLog[]; // logged days in −7..−1
  ref: DayLog[]; // logged days in cycle days 4–10
}

export function windowsFor(cycles: Cycle[], days: Map<ISODate, DayLog>): Windows[] {
  const out: Windows[] = [];
  for (const c of cycles) {
    if (c.missedLogSuspect) continue;
    const next = addDays(c.start, c.length);
    const pre: DayLog[] = [], ref: DayLog[] = [];
    for (let k = 1; k <= 7; k++) { const d = days.get(addDays(next, -k)); if (isLogged(d)) pre.push(d!); }
    for (let k = 3; k <= 9; k++) { const d = days.get(addDays(c.start, k)); if (isLogged(d)) ref.push(d!); }
    if (pre.length >= 3 && ref.length >= 3) out.push({ cycle: c, nextStart: next, pre, ref });
  }
  return out;
}

export function tagElevated(w: Windows, s: TagSymptom): boolean {
  const f = TAGS[s];
  const preN = w.pre.filter(f).length;
  const refN = w.ref.filter(f).length;
  return preN >= 2 && preN / w.pre.length - refN / w.ref.length >= 0.3;
}

export function moodElevated(w: Windows, item: MoodItem, maxEver: number): boolean {
  const pre = w.pre.map((d) => d.mood?.[item]).filter((v): v is number => v !== undefined);
  const post = w.ref.map((d) => d.mood?.[item]).filter((v): v is number => v !== undefined);
  if (pre.length < 3 || post.length < 3 || maxEver < 2) return false;
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const change = (mean(pre) - mean(post)) / (maxEver - 1);
  return change >= 0.3 && Math.max(...pre) >= 4 && Math.max(...post) <= 3 && pre.filter((v) => v >= 4).length >= 2;
}

export interface Pattern {
  symptom: Symptom;
  status: 'consistent' | 'emerging';
  cyclesElevated: number;
  cyclesEligible: number;
}

export interface PatternResult {
  eligibleCycles: number;
  /** cycles still needed before patterns can show */
  needMore: number;
  patterns: Pattern[]; // top 3
  all: Pattern[];
}

export function findPatterns(cycles: Cycle[], days: Map<ISODate, DayLog>): PatternResult {
  const ws = windowsFor(cycles, days).slice(-6);
  const eligible = ws.length;
  if (eligible < 2) return { eligibleCycles: eligible, needMore: 2 - eligible, patterns: [], all: [] };
  const maxEver: Partial<Record<MoodItem, number>> = {};
  for (const d of days.values()) for (const m of MOOD_ITEMS) {
    const v = d.mood?.[m];
    if (v !== undefined) maxEver[m] = Math.max(maxEver[m] ?? 0, v);
  }
  const all: Pattern[] = [];
  const judge = (symptom: Symptom, elevated: (w: Windows) => boolean) => {
    const n = ws.filter(elevated).length;
    if (n === 0) return;
    const status = n >= 2 && n / eligible >= 2 / 3 ? 'consistent' : 'emerging';
    all.push({ symptom, status, cyclesElevated: n, cyclesEligible: eligible });
  };
  for (const s of Object.keys(TAGS) as TagSymptom[]) judge(s, (w) => tagElevated(w, s));
  for (const m of MOOD_ITEMS) judge(`mood_${m}`, (w) => moodElevated(w, m, maxEver[m] ?? 0));
  all.sort((a, b) => (a.status === b.status ? b.cyclesElevated - a.cyclesElevated : a.status === 'consistent' ? -1 : 1));
  return { eligibleCycles: eligible, needMore: 0, patterns: all.slice(0, 3), all };
}

/* ── "When things show up": how often each symptom appears in each (estimated) phase ── */

export type PhaseKey = 'period' | 'before' | 'egg' | 'after';
export type ChartSymptom = 'cramps' | 'lower_back' | 'mood_low' | 'breasts' | 'desire';

export function phaseOfDay(c: Cycle, date: ISODate): PhaseKey {
  const next = addDays(c.start, c.length);
  const ov = addDays(next, -lutealLength(c.length));
  if (date < addDays(c.start, c.periodLength)) return 'period';
  if (date < addDays(ov, -2)) return 'before';
  if (date <= addDays(ov, 1)) return 'egg';
  return 'after';
}

export function phaseRates(cycles: Cycle[], days: Map<ISODate, DayLog>, sex: SexLog[]): {
  rates: Record<ChartSymptom, Partial<Record<PhaseKey, number>>>; cyclesUsed: number;
} {
  const tally: Record<ChartSymptom, Partial<Record<PhaseKey, [number, number]>>> = {
    cramps: {}, lower_back: {}, mood_low: {}, breasts: {}, desire: {},
  };
  const bump = (s: ChartSymptom, p: PhaseKey, hit: number) => {
    const t = tally[s][p] ?? [0, 0];
    t[0] += hit; t[1] += 1; tally[s][p] = t;
  };
  let used = 0;
  for (const c of cycles) {
    if (c.missedLogSuspect) continue;
    let any = false;
    for (let k = 0; k < c.length; k++) {
      const date = addDays(c.start, k);
      const d = days.get(date);
      const ph = phaseOfDay(c, date);
      if (isLogged(d)) {
        any = true;
        bump('cramps', ph, (d!.cramps ?? 0) >= 3 ? 1 : 0);
        bump('lower_back', ph, d!.otherPain?.includes('lower_back') ? 1 : 0);
        if (d!.mood?.low !== undefined) bump('mood_low', ph, d!.mood.low >= 4 ? 1 : 0);
        bump('breasts', ph, d!.breasts === 'tender' || d!.breasts === 'swollen' ? 1 : 0);
      }
      for (const x of sex.filter((s) => s.date === date && s.desire !== undefined)) bump('desire', ph, (x.desire! - 1) / 4);
    }
    if (any) used++;
  }
  const rates = Object.fromEntries(Object.entries(tally).map(([s, ps]) => [s,
    Object.fromEntries(Object.entries(ps).map(([p, [h, n]]) => [p, n ? h / n : 0])),
  ])) as Record<ChartSymptom, Partial<Record<PhaseKey, number>>>;
  return { rates, cyclesUsed: used };
}
