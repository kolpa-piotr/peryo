import { describe, expect, it } from 'vitest';
import { CATALOG } from '../data/products';
import type { Dose } from '../data/types';
import { consecutiveDays, painkillerFacts } from './painkillers';

const H = 3_600_000;
const NOW = Date.UTC(2026, 11, 6, 18, 0); // 6 Dec 2026, 18:00
let n = 0;
const dose = (productId: string, hoursAgo: number, count = 1, date = '2026-12-06'): Dose =>
  ({ id: `d${n++}`, productId, time: NOW - hoursAgo * H, date, count });
const facts = (doses: Dose[], stage: 'cycling' | 'pregnant' = 'cycling') => painkillerFacts(doses, CATALOG, NOW, '2026-12-06', stage);

describe('Dolormin für Frauen leaflet (checked 6 Dec 2026)', () => {
  const p = CATALOG.find((x) => x.id === 'dolormin_frauen')!;
  it('matches the leaflet: 2 then 1 every 8–12 h, max 3 a day, 4 days', () => {
    expect(p.ingredients).toEqual([{ ingredient: 'naproxen', mg: 250 }]);
    expect(p.leaflet?.maxPerDay).toBe(3);
    expect(p.leaflet?.minIntervalH).toBe(8);
    expect(p.leaflet?.maxDays).toBe(4);
  });
});

describe('totals and leaflet maximum', () => {
  it('totals the last 24 h by product and ingredient', () => {
    const f = facts([dose('dolormin_frauen', 10, 2), dose('dolormin_frauen', 1, 1)]);
    const t = f.totals[0];
    expect(t.count24).toBe(3);
    expect(t.mg24.naproxen).toBe(750);
    expect(t.minutesSinceLast).toBe(60);
    expect(f.safety).toEqual([]); // 3 is the leaflet max, not over it
  });

  it('doses older than 24 h fall out of the total', () => {
    const f = facts([dose('dolormin_frauen', 25, 2, '2026-12-05'), dose('dolormin_frauen', 2, 1)]);
    expect(f.totals[0].count24).toBe(1);
  });

  it('flags going over the leaflet maximum as urgent', () => {
    const f = facts([dose('dolormin_frauen', 20, 2), dose('dolormin_frauen', 10, 1), dose('dolormin_frauen', 1, 1)]);
    expect(f.safety.map((s) => [s.key, s.level])).toEqual([['over_max', 'urgent']]);
  });

  it('products without verified limits never trigger over-max', () => {
    expect(facts([dose('ibuprofen_400', 1, 9)]).safety).toEqual([]);
  });
});

describe('cross-product checks', () => {
  it('two different NSAIDs within 24 h', () => {
    const f = facts([dose('dolormin_frauen', 5), dose('ibuprofen_400', 1)]);
    expect(f.safety.map((s) => s.key)).toEqual(['two_nsaids']);
  });

  it('two products of the same NSAID is not "two NSAIDs"', () => {
    expect(facts([dose('ibuprofen_200', 5), dose('ibuprofen_400', 1)]).safety).toEqual([]);
  });

  it('hidden paracetamol: two products containing it, with the total', () => {
    const f = facts([dose('paracetamol_500', 6, 2), dose('ibu_para', 1, 1)]);
    const s = f.safety.find((x) => x.key === 'two_paracetamol')!;
    expect(s.value).toBe(1500);
  });

  it('drotaverine is not an NSAID or paracetamol', () => {
    expect(facts([dose('no_spa', 2), dose('dolormin_frauen', 1)]).safety).toEqual([]);
  });

  it('metamizole shows its card for 7 days after use', () => {
    expect(facts([dose('pyralgina', 24 * 6, 1, '2026-11-30')]).safety.map((s) => s.key)).toEqual(['metamizole']);
    expect(facts([dose('pyralgina', 24 * 8, 1, '2026-11-28')]).safety).toEqual([]);
  });

  it('pregnancy + NSAID', () => {
    expect(facts([dose('dolormin_frauen', 1)], 'pregnant').safety.map((s) => s.key)).toEqual(['pregnancy_nsaid']);
  });
});

describe('consecutive days', () => {
  const days = ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
  it('counts days in a row ending today', () => {
    const ds = days.map((d, i) => ({ ...dose('dolormin_frauen', (4 - i) * 24 + 1), date: d }));
    expect(consecutiveDays(ds, CATALOG, 'naproxen', '2026-12-06')).toBe(5);
  });
  it('more days than the leaflet allows (4) raises a check', () => {
    const ds = days.map((d, i) => ({ ...dose('dolormin_frauen', (4 - i) * 24 + 1), date: d }));
    const f = facts(ds);
    expect(f.safety.find((s) => s.key === 'consecutive_days')?.value).toBe(5);
  });
  it('4 days is within the leaflet', () => {
    const ds = days.slice(1).map((d, i) => ({ ...dose('dolormin_frauen', (3 - i) * 24 + 1), date: d }));
    expect(facts(ds).safety).toEqual([]);
  });
});

describe('dose without a time', () => {
  it('counts for its own day, never for "last taken" or intervals', async () => {
    const { painkillerFacts } = await import('./painkillers');
    const { CATALOG } = await import('../data/products');
    const now = new Date(2026, 11, 6, 18, 0).getTime();
    const doses = [{ id: 'a', productId: 'dolormin_frauen', time: new Date(2026, 11, 6, 12, 0).getTime(), timeUnknown: true, date: '2026-12-06', count: 2 }];
    const f = painkillerFacts(doses as never, CATALOG, now, '2026-12-06', 'cycling');
    const t = f.totals.find((x) => x.product.id === 'dolormin_frauen')!;
    expect(t.count24).toBe(2);
    expect(t.minutesSinceLast).toBeUndefined();
    const y = painkillerFacts([{ ...doses[0], date: '2026-12-05' }] as never, CATALOG, now, '2026-12-06', 'cycling');
    expect(y.totals.find((x) => x.product.id === 'dolormin_frauen')?.count24 ?? 0).toBe(0);
  });
});
