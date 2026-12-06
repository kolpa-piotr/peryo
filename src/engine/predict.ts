/**
 * Peryo prediction engine — pure functions, no UI, no storage.
 * Every rule here is from claude/knowledge-base-rule-set.md; [S] = sourced, [I] = design inference.
 */
import { addDays, diffDays, type ISODate } from '../lib/dates';
import type { DayLog, Flow, LifeStage, Profile } from '../data/types';

// ── Constants ────────────────────────────────────────────────────────────────

export const MIN_VALID_CYCLE = 10; // [S] Apple WHS / Bull 2019
export const MAX_VALID_CYCLE = 90; // [S]
export const SHRINK_K = 2.5; // [I] prior weight in cycles
export const SIGMA_FLOOR = 1.5; // [I]
export const RECENCY_HALF_LIFE = 6; // [I] cycles
export const MAX_CYCLES_USED = 12;
export const POP_MEAN = 28.7; // [S] Apple WHS
export const OV_SD = 2.4; // [S] luteal SD, Bull 2019

const FLOW_RANK: Record<Flow, number> = { none: 0, spotting: 1, light: 2, medium: 3, heavy: 4 };

// ── Types ────────────────────────────────────────────────────────────────────

export interface Period {
  start: ISODate;
  end: ISODate; // last day with flow ≥ light
  length: number;
  seeded?: boolean; // came from setup, not from logs
}

export interface Cycle {
  start: ISODate;
  length: number;
  periodLength: number;
  /** looks like a forgotten period log — asked about and left out of the estimate */
  missedLogSuspect: boolean;
}

export type Confidence = 'low' | 'medium' | 'high';
/** calendar only → estimate; fertile-type discharge → likely; positive LH test → likely, soon [I] */
export type FertileLabel = 'estimate' | 'likely' | 'likely_soon';
export type Phase = 'period' | 'before' | 'egg' | 'after';

export interface Prediction {
  status: 'ok' | 'no_data' | 'paused';
  pausedReason?: 'pregnant' | 'postpartum';
  /** hormonal contraception: hide phases + fertile window */
  hideFertility: boolean;
  /** "may be irregular" after stopping contraception */
  mayBeIrregular: boolean;

  lastStart?: ISODate;
  cycleDay?: number;
  cycleLength: number; // μ, rounded to 0.1
  sigma: number;
  confidence: Confidence;
  cyclesUsed: number;

  nextStart?: ISODate; // most likely
  rangeStart?: ISODate;
  rangeEnd?: ISODate;
  lateByDays?: number; // >0 once today is past the range

  periodLength: number;
  eggRelease?: ISODate;
  eggReleaseSd: number;
  eggFromTest?: boolean;
  fertileLabel?: FertileLabel;
  fertileStart?: ISODate;
  fertileEnd?: ISODate;
  phase?: Phase;
  phaseDays?: { period: number; before: number; egg: number; after: number };

  periods: Period[];
  cycles: Cycle[];
  /** ask "Did you have a period around <date>?" */
  missedLogQuestion?: ISODate;
  /** the cycle the question is about — stored if she answers "No" */
  missedLogCycleStart?: ISODate;
}

// ── Small statistics helpers ─────────────────────────────────────────────────

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function weightedMedian(xs: number[], ws: number[]): number {
  const pairs = xs.map((x, i) => [x, ws[i]] as const).sort((a, b) => a[0] - b[0]);
  const total = ws.reduce((a, b) => a + b, 0);
  let acc = 0;
  for (let i = 0; i < pairs.length; i++) {
    acc += pairs[i][1];
    if (acc > total / 2) return pairs[i][0];
    if (Math.abs(acc - total / 2) < 1e-9) return (pairs[i][0] + pairs[i + 1][0]) / 2;
  }
  return pairs[pairs.length - 1][0];
}

/** robust SD: 1.4826 × median absolute deviation */
export function madSigma(xs: number[]): number {
  const m = median(xs);
  return 1.4826 * median(xs.map((x) => Math.abs(x - m)));
}

// ── Priors by age [I] (from Bull 2019 + Apple WHS) ───────────────────────────

export function priorMean(age?: number): number {
  if (!age) return POP_MEAN;
  if (age < 25) return 29.5;
  if (age < 30) return 29;
  if (age < 35) return 28.5;
  return 28;
}

export function priorSigma(age?: number, lifeStage?: LifeStage): number {
  if (lifeStage === 'perimenopause' || (age && age >= 45)) return 5.4;
  if (!age) return 4.5;
  if (age < 25) return 5;
  if (age < 30) return 4.5;
  return 4;
}

// ── Step 1: periods from daily logs ──────────────────────────────────────────

/**
 * A period is a run of days with flow ≥ light (spotting never starts one) [S].
 * Flow days separated by a single gap day are the same period [S]; ≥2 flow-free
 * days before a flow day make it a new period start [S].
 */
export function findPeriods(days: Iterable<DayLog>): Period[] {
  const flowDays = [...days]
    .filter((d) => d.flow && FLOW_RANK[d.flow] >= FLOW_RANK.light)
    .map((d) => d.date)
    .sort();
  const periods: Period[] = [];
  for (const date of flowDays) {
    const cur = periods[periods.length - 1];
    if (cur && diffDays(cur.end, date) <= 2) {
      cur.end = date;
      cur.length = diffDays(cur.start, date) + 1;
    } else {
      periods.push({ start: date, end: date, length: 1 });
    }
  }
  return periods;
}

/** Adds the setup "last period start" if no logged period begins within a week of it. */
export function withSeed(periods: Period[], profile: Profile): Period[] {
  const seed = profile.seedPeriodStart;
  if (!seed) return periods;
  if (periods.some((p) => Math.abs(diffDays(seed, p.start)) <= 7)) return periods;
  const len = profile.usualPeriodLength ?? 5;
  const seeded: Period = { start: seed, end: addDays(seed, len - 1), length: len, seeded: true };
  return [...periods, seeded].sort((a, b) => a.start.localeCompare(b.start));
}

// ── Step 2: cycles + missed-log detection ────────────────────────────────────

/**
 * Missed-log suspect [S thresholds, I combination]:
 *  - longer than reference median + median adjacent difference + 15 days (Apple artifact rule), or
 *  - roughly twice the reference median (±15%).
 * The reference is the other valid cycles, or the usual length / prior while there are fewer than 2.
 */
export function buildCycles(periods: Period[], fallbackMedian: number, confirmedLong: Set<ISODate> = new Set()): Cycle[] {
  const raw: Cycle[] = [];
  for (let i = 0; i < periods.length - 1; i++) {
    const length = diffDays(periods[i].start, periods[i + 1].start);
    if (length < MIN_VALID_CYCLE || length > MAX_VALID_CYCLE) continue;
    raw.push({ start: periods[i].start, length, periodLength: periods[i].length, missedLogSuspect: false });
  }
  for (let i = 0; i < raw.length; i++) {
    const others = raw.filter((_, j) => j !== i).map((c) => c.length);
    const ref = others.length >= 2 ? median(others) : fallbackMedian;
    const adj: number[] = [];
    for (let j = 1; j < others.length; j++) adj.push(Math.abs(others[j] - others[j - 1]));
    const adjMed = adj.length ? median(adj) : 0;
    const L = raw[i].length;
    const appleRule = L > ref + adjMed + 15;
    const doubleRule = Math.abs(L - 2 * ref) <= 0.15 * ref * 2 && L >= 1.7 * ref;
    // She answered "No" to "Did you have a period around…?" → the long cycle is real
    raw[i].missedLogSuspect = (appleRule || doubleRule) && !confirmedLong.has(raw[i].start);
  }
  return raw;
}

// ── Step 3: the estimate ─────────────────────────────────────────────────────

export interface Estimate {
  mu: number;
  sigma: number;
  n: number;
  confidence: Confidence;
}

export function estimateCycle(cycles: Cycle[], profile: Profile): Estimate {
  const usable = cycles.filter((c) => !c.missedLogSuspect).slice(-MAX_CYCLES_USED);
  const n = usable.length;
  const muPrior = profile.usualCycleLength ?? priorMean(profile.age);
  const sdPrior = priorSigma(profile.age, profile.lifeStage);

  let mu = muPrior;
  let sigma = sdPrior;
  if (n > 0) {
    const xs = usable.map((c) => c.length);
    // most recent cycle has weight 1, halving every RECENCY_HALF_LIFE cycles
    const ws = xs.map((_, i) => Math.pow(0.5, (n - 1 - i) / RECENCY_HALF_LIFE));
    const muPersonal = weightedMedian(xs, ws);
    mu = (n * muPersonal + SHRINK_K * muPrior) / (n + SHRINK_K);
    if (n >= 2) {
      const sdPersonal = madSigma(xs);
      const nSd = n - 1;
      sigma = Math.sqrt((nSd * sdPersonal ** 2 + SHRINK_K * sdPrior ** 2) / (nSd + SHRINK_K));
    }
  }
  sigma = Math.max(SIGMA_FLOOR, sigma);
  const confidence: Confidence = n <= 2 ? 'low' : n >= 6 && sigma <= 3 ? 'high' : 'medium';
  return { mu: Math.round(mu * 10) / 10, sigma: Math.round(sigma * 10) / 10, n, confidence };
}

/** Median of the last 3–6 completed periods, shrunk toward usual length / 5 days [S prior, I rule]. */
export function estimatePeriodLength(periods: Period[], profile: Profile, todayDate: ISODate): number {
  const prior = profile.usualPeriodLength ?? 5;
  const done = periods.filter((p) => !p.seeded && diffDays(p.end, todayDate) >= 2).slice(-6);
  if (!done.length) return prior;
  const n = done.length;
  const est = (n * median(done.map((p) => p.length)) + 1.5 * prior) / (n + 1.5);
  return Math.max(2, Math.min(10, Math.round(est)));
}

/** Luteal length L: 12 default, 11 if cycles ≤24 d, 13 if ≥31 d [S bin means, I rule]. */
export function lutealLength(mu: number): number {
  if (mu <= 24) return 11;
  if (mu >= 31) return 13;
  return 12;
}

// ── Step 4: put it together for "today" ──────────────────────────────────────

export interface PredictOptions {
  /** cycle starts she confirmed as genuinely long (answered "No" to the missed-log question) */
  confirmedLong?: Iterable<ISODate>;
}

const FERTILE_MUCUS = new Set(['watery', 'egg_white']);

export function predict(days: Iterable<DayLog>, profile: Profile, todayDate: ISODate, opts: PredictOptions = {}): Prediction {
  const dayArr = [...days];
  const logged = findPeriods(dayArr);
  const periods = withSeed(logged, profile);
  const fallback = profile.usualCycleLength ?? priorMean(profile.age);
  const confirmed = new Set(opts.confirmedLong ?? []);
  const cycles = buildCycles(periods, fallback, confirmed);
  const est = estimateCycle(cycles, profile);
  const periodLength = estimatePeriodLength(periods, profile, todayDate);

  const base: Prediction = {
    status: 'no_data',
    hideFertility: profile.lifeStage === 'hormonal_contraception',
    mayBeIrregular: false,
    cycleLength: est.mu,
    sigma: est.sigma,
    confidence: est.confidence,
    cyclesUsed: est.n,
    periodLength,
    eggReleaseSd: Math.round(Math.sqrt(est.sigma ** 2 + OV_SD ** 2) * 10) / 10,
    periods,
    cycles,
  };

  // Special states [S/I]
  if (profile.lifeStage === 'pregnant') return { ...base, status: 'paused', pausedReason: 'pregnant' };
  if (profile.lifeStage === 'postpartum') {
    const since = profile.lifeStageSince;
    const firstAfter = since ? periods.find((p) => p.start >= since && !p.seeded) : undefined;
    if (!firstAfter) return { ...base, status: 'paused', pausedReason: 'postpartum' };
  }

  const last = periods.filter((p) => p.start <= todayDate).pop();
  if (!last) return base;

  // Stopped contraception: fresh start; next ~3 cycles "may be irregular"
  if (profile.lifeStage === 'stopped_contraception' && profile.lifeStageSince) {
    const since = profile.lifeStageSince;
    const cyclesSince = periods.filter((p) => p.start >= since).length;
    base.mayBeIrregular = cyclesSince <= 3;
  }

  const cycleDay = diffDays(last.start, todayDate) + 1;
  const mostLikely = addDays(last.start, Math.round(est.mu));
  let rangeStart = addDays(last.start, Math.round(est.mu - est.sigma));
  const rangeEnd = addDays(last.start, Math.round(est.mu + est.sigma));
  // Once today has passed the start of the range without a period, condition on "not yet" [I]
  if (rangeStart < todayDate && todayDate <= rangeEnd) rangeStart = todayDate;
  const lateByDays = todayDate > rangeEnd ? diffDays(mostLikely, todayDate) : 0;

  // Egg release + estimated fertile window [S Wilcox window, I widening]
  const L = lutealLength(est.mu);
  let eggRelease = addDays(mostLikely, -L);
  const widen = est.confidence === 'low' ? 2 : est.confidence === 'medium' ? 1 : 0;
  let fertileStart = addDays(eggRelease, -5 - widen);
  let fertileEnd = addDays(eggRelease, 1 + widen);
  let fertileLabel: FertileLabel = 'estimate';
  let eggFromTest = false;
  let eggReleaseSd = base.eggReleaseSd;

  // Signals from this cycle's logs (only after the period has ended)
  const thisCycle = dayArr.filter((d) => d.date > last.end && d.date <= todayDate);
  // A positive LH test: egg release likely in the next 1–2 days [S PMC9464748]. The first positive counts
  // (double peaks are common, so a later positive doesn't move it again).
  const firstLH = thisCycle.filter((d) => d.lhTest === 'positive').map((d) => d.date).sort()[0];
  if (firstLH) {
    eggRelease = addDays(firstLH, 1);
    fertileStart = addDays(eggRelease, -5);
    fertileEnd = addDays(eggRelease, 1);
    fertileLabel = todayDate <= addDays(firstLH, 2) ? 'likely_soon' : 'likely';
    eggFromTest = true;
    eggReleaseSd = 1;
  } else if (
    // Egg-white or watery discharge near the estimated window raises "estimate" to "likely" [S NHS, I mapping]
    thisCycle.some((d) => d.discharge && FERTILE_MUCUS.has(d.discharge) && d.date >= addDays(fertileStart, -3) && d.date <= fertileEnd)
  ) {
    fertileLabel = 'likely';
  }

  // Phase "most likely" for today
  // The period is "most likely" still going until its usual length or the last logged flow day,
  // unless she logged "none" after it.
  const explicitlyStopped = dayArr.some((d) => d.date > last.end && d.date <= todayDate && d.flow === 'none');
  let periodEndEstimate = last.end;
  if (!explicitlyStopped) {
    const usualEnd = addDays(last.start, periodLength - 1);
    if (usualEnd > periodEndEstimate) periodEndEstimate = usualEnd;
  }
  const eggWinStart = addDays(eggRelease, -2);
  const eggWinEnd = addDays(eggRelease, 1);
  let phase: Phase;
  if (todayDate <= periodEndEstimate) phase = 'period';
  else if (todayDate < eggWinStart) phase = 'before';
  else if (todayDate <= eggWinEnd) phase = 'egg';
  else phase = 'after';

  const pLen = diffDays(last.start, periodEndEstimate) + 1;
  const total = Math.max(Math.round(est.mu), pLen + 6);
  const eggLen = diffDays(eggWinStart, eggWinEnd) + 1;
  const before = Math.max(1, diffDays(periodEndEstimate, eggWinStart) - 1);
  const after = Math.max(1, total - pLen - before - eggLen);

  // Missed-log question: the most recent suspect cycle, or an ongoing cycle at about 2× the length [I]
  let missedLogQuestion: ISODate | undefined;
  let missedLogCycleStart: ISODate | undefined;
  const suspect = [...cycles].reverse().find((c) => c.missedLogSuspect);
  if (suspect) {
    missedLogQuestion = addDays(suspect.start, Math.round(est.mu));
    missedLogCycleStart = suspect.start;
  } else if (cycleDay >= 2 * est.mu - 2 && !confirmed.has(last.start)) {
    missedLogQuestion = addDays(last.start, Math.round(est.mu));
    missedLogCycleStart = last.start;
  }

  return {
    ...base,
    status: 'ok',
    lastStart: last.start,
    cycleDay,
    nextStart: mostLikely,
    rangeStart,
    rangeEnd,
    lateByDays: lateByDays > 0 ? lateByDays : undefined,
    eggRelease: base.hideFertility ? undefined : eggRelease,
    eggReleaseSd,
    eggFromTest: base.hideFertility ? undefined : eggFromTest,
    fertileLabel: base.hideFertility ? undefined : fertileLabel,
    fertileStart: base.hideFertility ? undefined : fertileStart,
    fertileEnd: base.hideFertility ? undefined : fertileEnd,
    phase: base.hideFertility ? undefined : phase,
    phaseDays: base.hideFertility ? undefined : { period: pLen, before, egg: eggLen, after },
    missedLogQuestion,
    missedLogCycleStart,
  };
}
