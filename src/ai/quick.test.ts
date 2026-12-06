import { describe, expect, it } from 'vitest';
import type { Profile } from '../data/types';
import { CATALOG } from '../data/products';
import { predict } from '../engine/predict';
import { outlook } from '../engine/forecast';
import { build } from '../engine/testkit';
import { healthyPerson } from '../engine/realism';
import { matchQuick, quickAnswer, QUICK_QUESTIONS, type QuickInput } from './quick';

const prof = { lifeStage: 'cycling', age: 28, usualCycleLength: 29, seedPeriodStart: '2026-11-22' } as unknown as Profile;
const input = (days: QuickInput['days'], today: string, doses: QuickInput['doses'] = [], profile: Profile = prof): QuickInput => {
  const p = predict(days.values(), profile, today);
  return { p, days, doses, products: CATALOG, profile, outlook: outlook(p, days, today, 90), today };
};
const noSeed = { lifeStage: 'cycling', age: 28 } as Profile;
const all = (qa: ReturnType<typeof quickAnswer>) => [qa.answer, ...qa.sections.map((s) => s.text)].join(' ');

describe('Ask Peryo instant answers', () => {
  it('typed questions route to the right instant answer', () => {
    expect(matchQuick('when will my period come?')).toBe('next');
    expect(matchQuick('is my period late')).toBe('next');
    expect(matchQuick('what helps with cramps')).toBe('cramps');
    expect(matchQuick('why am I so moody lately')).toBe('mood');
    expect(matchQuick('which days will be hard this week')).toBe('tough');
    expect(matchQuick('can I eat chocolate')).toBeNull();
    for (const q of QUICK_QUESTIONS) expect(matchQuick(q.q)).toBe(q.id);
  });

  it('brand-new user: every answer is honest about what it can’t tell yet, and still useful', () => {
    const x = input(new Map(), '2026-12-06');
    const next = quickAnswer('next', x);
    expect(next.answer).toMatch(/Most likely around/);
    expect(next.sections[0].label).toMatch(/Rough guess/);
    expect(all(next)).toMatch(/more period/);
    const tough = quickAnswer('tough', x);
    expect(tough.answer).toMatch(/can’t tell yet/);
    expect(all(tough)).toMatch(/hardest stretch/); // general knowledge still given
    const cr = quickAnswer('cramps', x);
    expect(cr.answer).toMatch(/haven’t rated/);
    expect(all(cr)).toMatch(/Heat/);
    const mood = quickAnswer('mood', x);
    expect(mood.answer).toMatch(/progesterone/);
    expect(all(mood)).toMatch(/usually lifts/);
    expect(all(mood)).toMatch(/can’t see your own pattern yet/);
  });

  it('with real data: names her tough days, what helped her, and her own mood pattern', () => {
    const h = build('2026-06-01', [28, 28, 28, 28, 28, 28], { checkIns: true });
    for (let i = 0; i < 6; i++) {
      for (let d = -5; d <= -1; d++) h.on(i, d, { mood: { low: 5 } });
      h.on(i, 1, { cramps: 7, reliefTried: ['heat'], reliefHelped: 'yes' });
      h.on(i, 2, { cramps: 5, reliefTried: ['rest'], reliefHelped: 'partly' });
    }
    const today = h.date(6, 3);
    const x = input(h.days, today, [], noSeed);
    const tough = quickAnswer('tough', x);
    expect(tough.answer).toMatch(/Keep it lighter on .*low mood/);
    expect(tough.visual?.kind).toBe('ranges');
    const cr = quickAnswer('cramps', x);
    expect(cr.answer).toMatch(/^Heat works best for you/);
    expect(all(cr)).toMatch(/worst on day 1/);
    expect(cr.visual?.kind).toBe('bars');
    const mood = quickAnswer('mood', x);
    expect(all(mood)).toMatch(/Your logs show it too: low mood rose .* in \d of your last \d cycles/);
    expect(quickAnswer('next', x).sections[0].label).toMatch(/Sure|Fairly sure/);
  });

  it('late: no invented date', () => {
    const h = build('2026-08-01', [28, 28, 28, 28]);
    const x = input(h.days, h.date(4, 35), [], noSeed); // 7 days past the most likely day
    const next = quickAnswer('next', x);
    expect(next.answer).toMatch(/later than expected/);
    expect(next.visual).toBeUndefined();
  });

  it('never names a medicine or a dose, for 100 realistic people', () => {
    for (let i = 1; i <= 100; i++) {
      const h = healthyPerson(i, 1 + (i % 8));
      const x = input(h.days, h.today, h.doses, noSeed);
      for (const q of QUICK_QUESTIONS) {
        const text = all(quickAnswer(q.id, x));
        expect(text).not.toMatch(/\b(tablets?|doses?|take \d)\b/i); // product names she logged herself may appear, never doses
        expect(text.length).toBeGreaterThan(60);
      }
    }
  });
});
