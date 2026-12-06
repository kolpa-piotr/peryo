import { describe, expect, it } from 'vitest';
import { addDays, diffDays } from '../lib/dates';
import { predict } from './predict';
import { forecastCycles, likely, outlook, planner } from './forecast';
import { build } from './testkit';

const P = { lifeStage: 'cycling' as const };

describe('forecastCycles', () => {
  it('six regular cycles: next 6 periods ~28 days apart, ranges widening, confidence fading', () => {
    const h = build('2026-01-01', Array(6).fill(28));
    const today = addDays(h.last, 5);
    const p = predict(h.days.values(), P, today);
    const f = forecastCycles(p, today, 6);
    expect(f.length).toBe(6);
    expect(f[0].start).toBe(p.nextStart);
    expect(diffDays(f[0].start, f[1].start)).toBe(28);
    const width = (i: number) => diffDays(f[i].rangeStart, f[i].rangeEnd);
    expect(width(5)).toBeGreaterThan(width(1));
    expect(f.map((x) => x.confidence)).toEqual(['high', 'medium', 'low', 'low', 'low', 'low']);
    expect(f[0].eggRelease).toBe(addDays(f[0].start, 16));
  });

  it('hormonal contraception: periods only, no fertile window', () => {
    const h = build('2026-01-01', Array(3).fill(28));
    const p = predict(h.days.values(), { lifeStage: 'hormonal_contraception' }, addDays(h.last, 3));
    const f = forecastCycles(p, addDays(h.last, 3));
    expect(f[0].fertileStart).toBeUndefined();
  });

  it('no data → no forecast', () => {
    expect(forecastCycles(predict([], P, '2026-12-06'), '2026-12-06')).toEqual([]);
  });
});

describe('outlook + planner', () => {
  // cramps on days 1–2 and low mood on the 4 days before each period, in 4 cycles
  const h = build('2026-01-01', Array(4).fill(28));
  for (let i = 0; i < 4; i++) {
    h.on(i, 1, { cramps: 7 }); h.on(i, 2, { cramps: 5 });
    for (let d = -4; d <= -1; d++) h.on(i, d, { mood: { low: 5 } });
  }
  const today = addDays(h.last, 20); // day 21 of the current cycle
  const p = predict(h.days.values(), P, today);
  const o = outlook(p, h.days, today, 30);

  it('finds low mood in the days before the next period (aligned by days-to-next)', () => {
    const before = o.find((d) => d.daysToNext === 2)!;
    expect(likely(before)[0]).toMatchObject({ symptom: 'mood_low', hits: 4, of: 4, p: 1 });
  });

  it('finds cramps on day 1 of the next cycle', () => {
    const d1 = o.find((d) => d.cycleDay === 1)!;
    expect(d1.phase).toBe('period');
    expect(likely(d1).map((c) => c.symptom)).toContain('cramps');
  });

  it('mid-cycle days with nothing logged are "usually easier"', () => {
    const plan = planner(o);
    expect(plan.some((r) => r.kind === 'easier')).toBe(true);
    const light = plan.filter((r) => r.kind === 'light');
    expect(light.length).toBeGreaterThanOrEqual(1);
    expect(light[0].why).toContain('mood_low');
  });

  it('with only one past cycle there is not enough data', () => {
    const h1 = build('2026-01-01', [28]);
    const t = addDays(h1.last, 10);
    const o1 = outlook(predict(h1.days.values(), P, t), h1.days, t, 10);
    expect(o1.every((d) => d.coverage < 2 && d.chances.length === 0)).toBe(true);
    expect(planner(o1).every((r) => r.kind === 'unknown')).toBe(true);
  });
});

describe('egg travelling day', () => {
  it('marks the day after egg release as travelling, never the same day', async () => {
    const { build } = await import('./testkit');
    const { predict } = await import('./predict');
    const h = build('2026-06-01', [28, 28, 28, 28]);
    const today = h.date(4, 2);
    const p = predict(h.days.values(), { lifeStage: 'cycling', age: 28 } as never, today);
    const o = outlook(p, h.days, today, 60);
    const eggs = o.filter((d) => d.egg).map((d) => d.date);
    const wander = o.filter((d) => d.wander).map((d) => d.date);
    expect(eggs.length).toBeGreaterThan(0);
    for (const e of eggs) expect(wander).toContain(addDays(e, 1));
    expect(o.some((d) => d.egg && d.wander)).toBe(false);
  });
});
