import { describe, expect, it } from 'vitest';
import { addDays } from '../lib/dates';
import type { Profile } from '../data/types';
import { CATALOG } from '../data/products';
import { predict } from './predict';
import { outlook } from './forecast';
import { prepCards } from './prep';
import { build } from './testkit';
import { healthyPerson } from './realism';

const prof = { lifeStage: 'cycling', age: 28 } as Profile;
const labels = { heat: 'Heat', rest: 'Rest', movement: 'Movement', painkiller: 'Painkiller', other: 'Something else' };

describe('Get ready', () => {
  const h = build('2026-06-01', [28, 28, 28, 28, 28]);
  for (let i = 0; i < 5; i++) {
    h.on(i, 1, { flow: 'heavy', cramps: 8, reliefTried: ['heat'], reliefHelped: 'yes' });
    h.on(i, 2, { cramps: 4 });
    h.on(i, 14, { otherPain: ['mid_twinge'], checkInDone: true });
  }

  it('3 days before the period: personal items first-hand from her logs', () => {
    const p0 = predict(h.days.values(), prof, h.date(5, 1));
    const today = addDays(p0.nextStart!, -3);
    const p = predict(h.days.values(), prof, today);
    const c = prepCards({ p, days: h.days, doses: [], products: CATALOG, today, reliefLabels: labels }).find((x) => x.kind === 'period')!;
    expect(c.title).toMatch(/in about 3 days/);
    const text = c.items.map((i) => i.text).join(' ');
    expect(text).toMatch(/Heat helped you before \(rated 5 times\)/);
    expect(text).toMatch(/Day 1 of your period is usually your toughest/);
    expect(text).toMatch(/usually heavy/);
    expect(c.items.filter((i) => i.yours).length).toBeGreaterThanOrEqual(3);
  });

  it('around egg release: names the uncomfortable days and her own history', () => {
    const p0 = predict(h.days.values(), prof, h.date(5, 1));
    const today = addDays(p0.eggRelease!, -2);
    const p = predict(h.days.values(), prof, today);
    const c = prepCards({ p, days: h.days, doses: [], products: CATALOG, today, reliefLabels: labels }).find((x) => x.kind === 'egg')!;
    expect(c).toBeDefined();
    expect(c.items[0].text).toMatch(/you logged discomfort around egg release in \d of your last \d cycles/);
    expect(c.items.some((i) => /not contraception/.test(i.text))).toBe(true);
    const o = outlook(p, h.days, today, 10);
    expect(o.filter((d) => d.twinge === 'yours').length).toBe(3);
  });

  it('no egg card on hormonal contraception; never a dose or medicine name', () => {
    const hc = { lifeStage: 'hormonal_contraception', age: 28 } as Profile;
    for (let i = 1; i <= 80; i++) {
      const x = healthyPerson(i, 2 + (i % 6));
      for (const profile of [prof, hc]) {
        const p = predict(x.days.values(), profile, x.today);
        const cards = prepCards({ p, days: x.days, doses: x.doses, products: CATALOG, today: x.today, reliefLabels: labels });
        if (profile === hc) expect(cards.some((c) => c.kind === 'egg')).toBe(false);
        for (const c of cards) for (const it of c.items) {
          expect(it.text).not.toMatch(/\b(\d+ ?mg|tablets?|doses?|ibuprofen|paracetamol|naproxen|dolormin)\b/i);
          expect(it.text).not.toMatch(/\bsafe (day|days)\b/i);
        }
      }
    }
  });
});
