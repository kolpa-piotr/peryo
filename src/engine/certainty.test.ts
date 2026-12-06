import { describe, expect, it } from 'vitest';
import { addDays } from '../lib/dates';
import type { Profile } from '../data/types';
import { predict } from './predict';
import { certainty } from './certainty';
import { forecastCycles } from './forecast';
import { build } from './testkit';
import { healthyPerson } from './realism';

const prof: Profile = { lifeStage: 'cycling', age: 28 } as Profile;
const cert = (lens: number[], dayInLast: number, profile = prof) => {
  const h = build('2026-01-01', lens);
  const today = h.date(lens.length, dayInLast);
  const p = predict(h.days.values(), profile, today);
  return { c: certainty(p, profile)!, p, today };
};

describe('how sure is this?', () => {
  it('one period, no cycle yet → rough guess from setup, better after 3 more periods', () => {
    const { c } = cert([], 5);
    expect(c.level).toBe('low');
    expect(c.reasons[0].id).toBe('setup_only');
    expect(c.better).toEqual({ id: 'after', periods: 3, to: 'medium' });
  });
  it('2 cycles → few cycles, 1 more period to become reliable', () => {
    const { c } = cert([28, 29], 5);
    expect(c.level).toBe('low');
    expect(c.reasons).toContainEqual({ id: 'few_cycles', n: 2 });
    expect(c.better).toEqual({ id: 'after', periods: 1, to: 'medium' });
  });
  it('4 steady cycles → fairly sure, says which cycles, sharper after 2 more', () => {
    const { c } = cert([28, 29, 28, 27], 5);
    expect(c.level).toBe('medium');
    expect(c.reasons).toEqual([{ id: 'steady', n: 4, min: 27, max: 29 }]);
    expect(c.better).toEqual({ id: 'after', periods: 2, to: 'high' });
  });
  it('7 steady cycles → sure, nothing more to promise', () => {
    const { c } = cert([28, 29, 28, 27, 28, 29, 28], 5);
    expect(c.level).toBe('high');
    expect(c.better.id).toBe('already');
  });
  it('cycles that vary a lot → says the range, and admits more logs won’t fix it', () => {
    const { c } = cert([24, 33, 26, 35, 25, 34, 27], 5);
    expect(c.level).not.toBe('high');
    expect(c.reasons).toContainEqual({ id: 'varied', min: 25, max: 35 }); // last 6 cycles
    expect(c.better.id).toBe('steadier');
    expect(c.windowDays).toBeGreaterThanOrEqual(7);
  });
  it('a cycle that looks like a missed log is named as left out', () => {
    const { c } = cert([28, 28, 56, 28, 28], 5);
    expect(c.reasons).toContainEqual({ id: 'left_out', n: 1 });
  });
  it('stopped contraception → says why it is unsure', () => {
    const p2 = { ...prof, lifeStage: 'stopped_contraception', lifeStageSince: '2025-12-20' } as Profile;
    const { c } = cert([30, 34], 5, p2);
    expect(c.reasons.map((r) => r.id)).toContain('after_contraception');
  });
  it('late → low, no new date invented, resets when it starts', () => {
    const h = build('2026-01-01', [28, 28, 28, 28]);
    const today = addDays(h.last, 28 + 6);
    const p = predict(h.days.values(), prof, today);
    const c = certainty(p, prof)!;
    expect(c.level).toBe('low');
    expect(c.reasons[0]).toEqual({ id: 'late', days: 6 });
    expect(c.better.id).toBe('when_it_starts');
    // the next period is drawn as an open guess, never a firm date, and nothing after it is better than low
    const fc = forecastCycles(p, today, 4);
    expect(fc[0].open).toBe(true);
    expect(fc.every((f) => f.confidence === 'low')).toBe(true);
  });
  it('realistic people: confidence grows with logs and never claims "sure" on ≤2 cycles', () => {
    for (let i = 1; i <= 200; i++) {
      const h = healthyPerson(i, 1 + (i % 9));
      const p = predict(h.days.values(), prof, h.today);
      const c = certainty(p, prof);
      if (!c) continue;
      if (p.cyclesUsed <= 2) expect(c.level).toBe('low');
      expect(c.reasons.length).toBeGreaterThan(0);
      if (c.level === 'high') expect(c.better.id).toBe('already');
    }
  });
});
