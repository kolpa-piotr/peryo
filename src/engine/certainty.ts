/**
 * "How sure is this?" — the honest explanation behind every period forecast, computed from the same numbers the
 * prediction uses. No AI. It answers three questions for Lisa:
 *   1. how sure (low / medium / high + how wide the window is),
 *   2. why — the concrete reasons, in order of how much they matter,
 *   3. when it gets better — or that it won't, and why that's fine.
 * Thresholds follow predict.ts: confidence is low with ≤2 cycles, high with ≥6 cycles and σ ≤ 3 [I];
 * cycles vary by up to 7–9 days in healthy people [S FIGO], so a wide range is honest, not a fault.
 */
import { diffDays } from '../lib/dates';
import type { Profile } from '../data/types';
import type { Confidence, Prediction } from './predict';

export type Reason =
  | { id: 'setup_only' } // no full cycle logged yet — everything comes from the setup answer
  | { id: 'few_cycles'; n: number }
  | { id: 'varied'; min: number; max: number } // recent cycles differed a lot
  | { id: 'steady'; n: number; min: number; max: number }
  | { id: 'left_out'; n: number } // cycles that looked like a missed log
  | { id: 'after_contraception' }
  | { id: 'late'; days: number }
  | { id: 'hormonal' };

export type Better =
  | { id: 'after'; periods: number; to: Confidence } // log N more periods → reaches `to`
  | { id: 'steadier' } // more cycles alone won't narrow it; only steadier cycles will
  | { id: 'when_it_starts' } // late: the forecast resets on the day it starts
  | { id: 'already' }; // high — as good as calendar maths gets

export interface Certainty {
  level: Confidence;
  /** days in the "likely" window, e.g. 5 → "within 5 days" */
  windowDays: number;
  reasons: Reason[];
  better: Better;
}

const RECENT = 6;

export function certainty(p: Prediction, profile: Profile): Certainty | null {
  if (p.status !== 'ok' || !p.rangeStart || !p.rangeEnd) return null;
  const used = p.cycles.filter((c) => !c.missedLogSuspect);
  const recent = used.slice(-RECENT).map((c) => c.length);
  const n = p.cyclesUsed;
  const reasons: Reason[] = [];
  const level: Confidence = p.lateByDays ? 'low' : p.confidence;
  const windowDays = diffDays(p.rangeStart, p.rangeEnd) + 1;

  if (p.lateByDays) reasons.push({ id: 'late', days: p.lateByDays });
  if (profile.lifeStage === 'hormonal_contraception') reasons.push({ id: 'hormonal' });
  if (p.mayBeIrregular) reasons.push({ id: 'after_contraception' });

  if (n === 0) reasons.push({ id: 'setup_only' });
  else if (n <= 2) reasons.push({ id: 'few_cycles', n });

  const min = recent.length ? Math.min(...recent) : 0;
  const max = recent.length ? Math.max(...recent) : 0;
  const spread = max - min;
  // judged on her own recent cycles only — sigma also carries the population prior, which isn't her variation
  const varied = recent.length >= 2 && spread >= 7;
  if (varied) reasons.push({ id: 'varied', min, max });

  const leftOut = p.cycles.filter((c) => c.missedLogSuspect).length;
  if (leftOut) reasons.push({ id: 'left_out', n: leftOut });

  if (!reasons.length && n >= 3) reasons.push({ id: 'steady', n, min, max });

  let better: Better;
  if (p.lateByDays) better = { id: 'when_it_starts' };
  else if (n < 3) better = { id: 'after', periods: 3 - n, to: 'medium' }; // each new period completes a cycle
  else if (varied) better = { id: 'steadier' };
  else if (level !== 'high') better = { id: 'after', periods: Math.max(1, 6 - n), to: 'high' };
  else better = { id: 'already' };

  return { level, windowDays, reasons, better };
}
