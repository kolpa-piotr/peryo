import { describe, expect, it } from 'vitest';
import { findPeriods, buildCycles } from './predict';
import { findPatterns, phaseRates } from './patterns';
import { build, type History } from './testkit';

const cyclesOf = (h: History) => buildCycles(findPeriods(h.days.values()), 28.7);

/** low mood ≥4 on days −5..−1 of a cycle */
const pmsMood = (h: History, i: number) => { for (let d = -5; d <= -1; d++) h.on(i, d, { mood: { low: 5 } }); return h; };

describe('patterns (C-PASS adaptation)', () => {
  it('needs 2 eligible cycles before showing anything', () => {
    const h = pmsMood(build('2026-01-01', [28]), 0);
    const r = findPatterns(cyclesOf(h), h.days);
    expect(r.eligibleCycles).toBe(1);
    expect(r.needMore).toBe(1);
    expect(r.patterns).toEqual([]);
  });

  it('a calm history has no patterns', () => {
    const h = build('2026-01-01', [28, 28, 28, 28]);
    expect(findPatterns(cyclesOf(h), h.days).all).toEqual([]);
  });

  it('premenstrual low mood in 3 of 3 cycles is consistent', () => {
    const h = build('2026-01-01', [28, 28, 28]);
    [0, 1, 2].forEach((i) => pmsMood(h, i));
    const p = findPatterns(cyclesOf(h), h.days).patterns.find((x) => x.symptom === 'mood_low');
    expect(p).toEqual({ symptom: 'mood_low', status: 'consistent', cyclesElevated: 3, cyclesEligible: 3 });
  });

  it('only 1 of 3 cycles is emerging', () => {
    const h = pmsMood(build('2026-01-01', [28, 28, 28]), 1);
    expect(findPatterns(cyclesOf(h), h.days).patterns[0]).toMatchObject({ symptom: 'mood_low', status: 'emerging', cyclesElevated: 1 });
  });

  it('low mood all cycle long is NOT a premenstrual pattern (no symptom-free week)', () => {
    const h = build('2026-01-01', [28, 28, 28]);
    for (let i = 0; i < 3; i++) for (let d = 1; d <= 28; d++) h.on(i, d, { mood: { low: 5 } });
    expect(findPatterns(cyclesOf(h), h.days).all.find((x) => x.symptom === 'mood_low')).toBeUndefined();
  });

  it('breast tenderness before the period (tag rule, +30 pp)', () => {
    const h = build('2026-01-01', [28, 28]);
    for (const i of [0, 1]) for (let d = -6; d <= -1; d++) h.on(i, d, { breasts: 'tender' });
    expect(findPatterns(cyclesOf(h), h.days).patterns[0]).toMatchObject({ symptom: 'breasts', status: 'consistent' });
  });

  it('sparse logging (fewer than 3 of 7 days in a window) makes a cycle ineligible', () => {
    const h = build('2026-01-01', [28, 28], { checkIns: false });
    expect(findPatterns(cyclesOf(h), h.days).eligibleCycles).toBe(0);
  });

  it('at most 3 pattern cards', () => {
    const h = build('2026-01-01', [28, 28, 28]);
    for (const i of [0, 1, 2]) for (let d = -6; d <= -1; d++) {
      h.on(i, d, { breasts: 'tender', skin: 'acne', otherPain: ['lower_back', 'headache'], mood: { low: 5, irritability: 5 } });
    }
    const r = findPatterns(cyclesOf(h), h.days);
    expect(r.all.length).toBeGreaterThan(3);
    expect(r.patterns.length).toBe(3);
  });
});

describe('when things show up', () => {
  it('cramps concentrate in the period phase', () => {
    const h = build('2026-01-01', [28, 28]);
    for (const i of [0, 1]) for (let d = 1; d <= 2; d++) h.on(i, d, { cramps: 7 });
    const r = phaseRates(cyclesOf(h), h.days, []);
    expect(r.cyclesUsed).toBe(2);
    expect(r.rates.cramps.period).toBeCloseTo(0.4);
    expect(r.rates.cramps.after).toBe(0);
  });
});
