import { describe, expect, it } from 'vitest';
import { addDays, diffDays } from '../lib/dates';
import type { DayLog, Flow, Profile } from '../data/types';
import { buildCycles, estimateCycle, findPeriods, lutealLength, madSigma, predict, weightedMedian } from './predict';

/** Build a synthetic log: each cycle length in order, starting from `start`, with `period` bleeding days. */
function history(start: string, lengths: number[], period = 5, flow: Flow = 'medium'): DayLog[] {
  const out: DayLog[] = [];
  let s = start;
  for (const L of [...lengths, 0]) {
    for (let i = 0; i < period; i++) out.push({ date: addDays(s, i), flow: i === 0 ? 'heavy' : flow });
    s = addDays(s, L);
  }
  return out;
}
const P: Profile = { lifeStage: 'cycling' };

describe('periods', () => {
  it('spotting never starts a period', () => {
    expect(findPeriods([{ date: '2026-01-01', flow: 'spotting' }])).toEqual([]);
  });

  it('merges flow days 1 day apart, splits at 2+ flow-free days', () => {
    const p = findPeriods([
      { date: '2026-01-01', flow: 'heavy' },
      { date: '2026-01-03', flow: 'light' }, // 1-day gap → same period
      { date: '2026-01-06', flow: 'light' }, // 2-day gap → new period
    ]);
    expect(p.map((x) => [x.start, x.length])).toEqual([['2026-01-01', 3], ['2026-01-06', 1]]);
  });
});

describe('statistics', () => {
  it('weighted median and MAD sigma', () => {
    expect(weightedMedian([1, 2, 3], [1, 1, 1])).toBe(2);
    expect(weightedMedian([1, 100], [1, 3])).toBe(100);
    expect(madSigma([28, 28, 28, 28])).toBe(0);
  });

  it('luteal length by cycle mean', () => {
    expect(lutealLength(24)).toBe(11);
    expect(lutealLength(28)).toBe(12);
    expect(lutealLength(31)).toBe(13);
  });
});

describe('golden histories', () => {
  it('cold start: no logs → no prediction', () => {
    expect(predict([], P, '2026-12-06').status).toBe('no_data');
  });

  it('cold start with setup seed: usual length, low confidence, ± prior spread', () => {
    const r = predict([], { ...P, seedPeriodStart: '2026-12-01', usualCycleLength: 30 }, '2026-12-06');
    expect(r.status).toBe('ok');
    expect(r.nextStart).toBe('2026-12-31');
    expect(r.confidence).toBe('low');
    expect(r.cycleDay).toBe(6);
    expect(diffDays(r.rangeStart!, r.rangeEnd!)).toBeGreaterThanOrEqual(8); // ±4–5 days
  });

  it('very regular 28-day user: high confidence, tight range, egg release 12 days before', () => {
    const logs = history('2026-01-01', Array(10).fill(28));
    const last = addDays('2026-01-01', 280);
    const r = predict(logs, P, addDays(last, 5));
    expect(r.cyclesUsed).toBe(10);
    expect(r.confidence).toBe('high');
    expect(r.cycleLength).toBeGreaterThanOrEqual(28.1); // shrunk slightly toward 28.7
    expect(r.cycleLength).toBeLessThan(28.4);
    expect(r.nextStart).toBe(addDays(last, 28));
    expect(diffDays(r.rangeStart!, r.rangeEnd!)).toBeLessThanOrEqual(4);
    expect(r.eggRelease).toBe(addDays(last, 16));
    expect(r.fertileStart).toBe(addDays(last, 11));
    expect(r.fertileEnd).toBe(addDays(last, 17));
    expect(r.phase).toBe('before');
  });

  it('recent change is followed (recency weighting): 26 → 32', () => {
    const logs = history('2026-01-01', [26, 26, 26, 26, 26, 32, 32, 32, 32]);
    const r = predict(logs, P, '2026-11-01');
    expect(r.cycleLength).toBeGreaterThanOrEqual(30);
  });

  it('irregular user: medium confidence, wide range', () => {
    const logs = history('2026-01-01', [24, 35, 27, 38, 25, 33, 29]);
    const r = predict(logs, P, '2026-08-05');
    expect(r.confidence).toBe('medium');
    expect(diffDays(r.rangeStart!, r.rangeEnd!)).toBeGreaterThanOrEqual(8);
  });

  it('missed log: a ~double cycle is flagged, asked about, and left out of the estimate', () => {
    const logs = history('2026-01-01', [28, 28, 29, 56, 28, 28]);
    const cycles = buildCycles(findPeriods(logs), 28.7);
    expect(cycles.map((c) => c.missedLogSuspect)).toEqual([false, false, false, true, false, false]);
    const r = predict(logs, P, '2026-07-20');
    expect(r.cyclesUsed).toBe(5);
    expect(r.cycleLength).toBeLessThan(29);
    expect(r.missedLogQuestion).toBe(addDays(cycles[3].start, Math.round(r.cycleLength)));
  });

  it('cycles outside 10–90 days are ignored', () => {
    const logs = history('2026-01-01', [28, 95, 28]);
    expect(buildCycles(findPeriods(logs), 28.7).map((c) => c.length)).toEqual([28, 28]);
  });

  it('late: past the range says late by X days from the most likely date', () => {
    const logs = history('2026-01-01', Array(6).fill(28));
    const last = addDays('2026-01-01', 168);
    const r = predict(logs, P, addDays(last, 34));
    expect(r.lateByDays).toBe(34 - 28);
  });

  it('inside the range, the range starts today (conditioned on "not yet")', () => {
    const logs = history('2026-01-01', Array(3).fill(28));
    const last = addDays('2026-01-01', 84);
    const today = addDays(last, 28);
    const r = predict(logs, P, today);
    expect(r.rangeStart).toBe(today);
    expect(r.lateByDays).toBeUndefined();
  });

  it('phases through a cycle', () => {
    const logs = history('2026-01-01', Array(8).fill(28));
    const last = addDays('2026-01-01', 224);
    const at = (d: number) => predict(logs, P, addDays(last, d)).phase;
    expect(at(0)).toBe('period');
    expect(at(4)).toBe('period');
    expect(at(8)).toBe('before');
    expect(at(15)).toBe('egg');
    expect(at(22)).toBe('after');
  });

  it('logging "none" ends the period early', () => {
    const logs = [
      ...history('2026-01-01', Array(4).fill(28)),
    ].filter((d) => !(d.date >= addDays('2026-01-01', 112 + 2)));
    const last = addDays('2026-01-01', 112);
    logs.push({ date: addDays(last, 2), flow: 'none' });
    expect(predict(logs, P, addDays(last, 2)).phase).toBe('before');
  });

  it('hormonal contraception hides phases and fertile window', () => {
    const r = predict(history('2026-01-01', [28, 28]), { lifeStage: 'hormonal_contraception' }, '2026-02-10');
    expect(r.phase).toBeUndefined();
    expect(r.fertileStart).toBeUndefined();
    expect(r.nextStart).toBeDefined();
  });

  it('pregnant pauses predictions', () => {
    expect(predict(history('2026-01-01', [28]), { lifeStage: 'pregnant' }, '2026-02-10').status).toBe('paused');
  });

  it('postpartum: paused until the first period after, then predicts again', () => {
    const p: Profile = { lifeStage: 'postpartum', lifeStageSince: '2026-03-01' };
    expect(predict(history('2026-01-01', [28]), p, '2026-04-01').status).toBe('paused');
    const logs = [...history('2026-01-01', [28]), { date: '2026-05-01', flow: 'medium' as Flow }];
    expect(predict(logs, p, '2026-05-05').status).toBe('ok');
  });

  it('confidence tiers: 0–2 low, 3–5 medium, ≥6 with σ≤3 high', () => {
    const tier = (n: number) => estimateCycle(buildCycles(findPeriods(history('2026-01-01', Array(n).fill(28))), 28.7), P).confidence;
    expect(tier(2)).toBe('low');
    expect(tier(3)).toBe('medium');
    expect(tier(5)).toBe('medium');
    expect(tier(6)).toBe('high');
  });

  it('period length follows her own bleeds', () => {
    const r = predict(history('2026-01-01', Array(6).fill(28), 7), P, '2026-07-01');
    expect(r.periodLength).toBeGreaterThanOrEqual(6);
  });
});

describe('phase 2 signals', () => {
  const base = () => history('2026-01-01', Array(6).fill(28));
  const last = addDays('2026-01-01', 168);

  it('egg-white discharge near the window raises the label to "likely"', () => {
    const logs = [...base(), { date: addDays(last, 13), discharge: 'egg_white' as const }];
    const r = predict(logs, P, addDays(last, 13));
    expect(r.fertileLabel).toBe('likely');
  });

  it('creamy discharge does not', () => {
    const logs = [...base(), { date: addDays(last, 13), discharge: 'creamy' as const }];
    expect(predict(logs, P, addDays(last, 13)).fertileLabel).toBe('estimate');
  });

  it('a positive LH test moves egg release to the next day and labels it "likely, soon"', () => {
    const logs = [...base(), { date: addDays(last, 11), lhTest: 'positive' as const }];
    const r = predict(logs, P, addDays(last, 11));
    expect(r.eggRelease).toBe(addDays(last, 12));
    expect(r.fertileLabel).toBe('likely_soon');
    expect(r.eggFromTest).toBe(true);
    expect(r.fertileStart).toBe(addDays(last, 7));
    expect(r.fertileEnd).toBe(addDays(last, 13));
  });

  it('a later second positive LH does not move it again (double peaks)', () => {
    const logs = [...base(), { date: addDays(last, 11), lhTest: 'positive' as const }, { date: addDays(last, 14), lhTest: 'positive' as const }];
    expect(predict(logs, P, addDays(last, 15)).eggRelease).toBe(addDays(last, 12));
  });

  it('LH tests from the previous cycle are ignored', () => {
    const logs = [...base(), { date: addDays(last, -14), lhTest: 'positive' as const }];
    expect(predict(logs, P, addDays(last, 5)).eggFromTest).toBe(false);
  });

  it('answering "No" to the missed-log question puts the long cycle back into the estimate', () => {
    const logs = history('2026-01-01', [28, 28, 29, 56, 28, 28]);
    const suspectStart = addDays('2026-01-01', 85);
    const before = predict(logs, P, '2026-07-20');
    expect(before.missedLogCycleStart).toBe(suspectStart);
    const after = predict(logs, P, '2026-07-20', { confirmedLong: [suspectStart] });
    expect(after.missedLogQuestion).toBeUndefined();
    expect(after.cyclesUsed).toBe(6);
  });
});
