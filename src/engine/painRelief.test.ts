import { describe, expect, it } from 'vitest';
import { CATALOG } from '../data/products';
import type { DayLog, Dose } from '../data/types';
import { crampsByPeriodDay, whatHelped } from './painRelief';

const labels = { heat: 'Heat', rest: 'Rest', movement: 'Movement', painkiller: 'Painkiller', other: 'Other' };

describe('cramps by period day', () => {
  it('averages day 1, day 2… across periods and skips the setup seed', () => {
    const days = new Map<string, DayLog>([
      ['2026-10-01', { date: '2026-10-01', cramps: 8 }],
      ['2026-10-02', { date: '2026-10-02', cramps: 4 }],
      ['2026-10-29', { date: '2026-10-29', cramps: 6 }],
      ['2026-09-03', { date: '2026-09-03', cramps: 10 }],
    ]);
    const periods = [
      { start: '2026-09-03', end: '2026-09-07', length: 5, seeded: true },
      { start: '2026-10-01', end: '2026-10-05', length: 5 },
      { start: '2026-10-29', end: '2026-11-02', length: 5 },
    ];
    const r = crampsByPeriodDay(periods, days);
    expect(r.periodsUsed).toBe(2);
    expect(r.byDay).toEqual([{ day: 1, avg: 7, n: 2 }, { day: 2, avg: 4, n: 1 }]);
  });
});

describe('what helped', () => {
  it('scores methods (partly = half) and painkillers from their own rating', () => {
    const days: DayLog[] = [
      { date: '2026-10-01', reliefTried: ['heat', 'painkiller'], reliefHelped: 'yes' },
      { date: '2026-10-02', reliefTried: ['heat'], reliefHelped: 'partly' },
      { date: '2026-10-03', reliefTried: ['rest'], reliefHelped: 'no' },
    ];
    const doses: Dose[] = [{ id: 'a', productId: 'dolormin_frauen', time: 0, date: '2026-10-01', count: 2, helped: 'yes' }];
    const r = whatHelped(days, doses, CATALOG, labels);
    expect(r.map((x) => [x.label, x.score, x.times])).toEqual([
      ['Dolormin für Frauen', 1, 1],
      ['Heat', 0.75, 2],
      ['Rest', 0, 1],
    ]);
  });
});
