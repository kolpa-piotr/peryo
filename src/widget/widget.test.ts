import { describe, expect, it } from 'vitest';
import nacl from 'tweetnacl';
import { dayDiff, fromB64, fromUtf8, inWords, openWidget, parseWidgetCode, plan, plusDays, sealWidget, toB64, utf8, view, widgetCode, widgetId, type WidgetBlob } from './shared';
import { buildBlob } from './upload';
import { predict } from '../engine/predict';
import { build } from '../engine/testkit';
import { addDays } from '../lib/dates';

const blob = (over: Partial<WidgetBlob> = {}): WidgetBlob => ({
  v: 1, made: 0, app: 'https://x', lastStart: '2026-11-16', cycleLength: 28, periodLength: 5,
  nextStart: '2026-12-14', rangeStart: '2026-12-11', checkIns: [], remind: { checkIn: '20:00', soon: true, missed: true, news: true }, ...over,
});

describe('encoding', () => {
  it('base64 and utf-8 match the platform', () => {
    const bytes = nacl.randomBytes(37);
    expect(toB64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    expect([...fromB64(Buffer.from(bytes).toString('base64'))]).toEqual([...bytes]);
    const s = 'Grüße · ząb 🌸';
    expect([...utf8(s)]).toEqual([...Buffer.from(s, 'utf8')]);
    expect(fromUtf8(utf8(s))).toBe(s);
  });

  it('seals and opens; the wrong key opens nothing', () => {
    const key = nacl.randomBytes(32);
    const sealed = sealWidget(blob(), key, nacl.randomBytes(24));
    expect(openWidget(sealed, key)?.nextStart).toBe('2026-12-14');
    expect(openWidget(sealed, nacl.randomBytes(32))).toBeNull();
  });

  it('widget code round-trips and the id is stable, hex and key-specific', () => {
    const key = nacl.randomBytes(32);
    const c = parseWidgetCode(widgetCode('https://peryo-sync.example.workers.dev', key))!;
    expect([...c.key]).toEqual([...key]);
    expect(widgetId(key)).toMatch(/^[0-9a-f]{32}$/);
    expect(widgetId(key)).toBe(widgetId(key));
    expect(widgetId(nacl.randomBytes(32))).not.toBe(widgetId(key));
    expect(parseWidgetCode('PERYO1|https://x|abc')).toBeNull();
  });
});

describe('widget faces', () => {
  it('works out today from anchor dates', () => {
    const v = view(blob(), '2026-12-06');
    expect(v.cycleDay).toBe(21);
    expect(v.daysToNext).toBe(8);
    expect(inWords(v.daysToNext)).toBe('in ~8 days');
    expect(v.bars.length).toBe(28);
    expect(v.bars.filter((b) => b.period).length).toBe(5);
    expect(v.bars.findIndex((b) => b.today)).toBe(20);
    expect(v.strip.filter((d) => d.mark).map((d) => d.date)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']);
  });

  it('a late refresh still shows the right day; when overdue it says "any day"', () => {
    expect(view(blob(), '2026-12-09').cycleDay).toBe(24);
    expect(inWords(view(blob(), '2026-12-15').daysToNext)).toBe('any day');
  });

  it('never invents a period: long after the expected day it keeps counting and says "any day"', () => {
    const v = view(blob(), '2027-01-20');
    expect(v.cycleDay).toBeGreaterThan(35);
    expect(inWords(v.daysToNext)).toBe('any day');
    expect(v.bars.length).toBe(v.cycleDay);
  });

  it('paused or empty shows no numbers', () => {
    expect(view(blob({ paused: true, lastStart: undefined }), '2026-12-06').cycleDay).toBeUndefined();
    expect(view(null, '2026-12-06').ready).toBe(false);
  });
});

describe('reminders', () => {
  const now = new Date(2026, 11, 6, 21, 0); // 21:00, after today's check-in time
  it('check-in every evening for 7 days except days already done; heads-up the day before the range', () => {
    const r = plan(blob({ checkIns: ['2026-12-07'] }), now);
    const ids = r.map((x) => x.id);
    expect(ids.filter((i) => i.startsWith('peryo-checkin')).length).toBe(5); // today's time has passed, the 7th is done → 8th–12th
    expect(ids).not.toContain('peryo-checkin-2026-12-07');
    expect(ids).toContain('peryo-soon-2026-12-10');
    expect(r.every((x) => !/period|ovulat|pregnan|fertile/i.test(x.title))).toBe(true);
  });

  it('respects the switches and shows news once', () => {
    const off = plan(blob({ remind: { checkIn: null, soon: false, missed: false, news: false }, missedLog: true }), now);
    expect(off).toEqual([]);
    const news = blob({ news: { id: 'brief:x', at: now.getTime() - 1000 } });
    expect(plan(news, now).some((x) => x.id === 'peryo-news-brief:x')).toBe(true);
    expect(plan(news, now, 'brief:x').some((x) => x.id.startsWith('peryo-news'))).toBe(false);
  });
});

describe('app → widget', () => {
  it('builds a blob from the prediction with no sensitive fields', () => {
    const h = build('2026-06-01', Array(5).fill(28));
    h.on(4, 3, { note: 'secret', mood: { low: 6 } });
    const today = addDays(h.last, 10);
    h.days.set(today, { date: today, checkInDone: true });
    const p = predict(h.days.values(), { lifeStage: 'cycling' }, today);
    const b = buildBlob(p, h.days, { key: 'k', checkInTime: '20:00', soon: true, missed: false, news: true }, [], today);
    expect(b.lastStart).toBe(h.last);
    expect(b.checkIns).toContain(today);
    expect(JSON.stringify(b)).not.toMatch(/secret|mood|sex|note/i);
    expect(view(b, today).cycleDay).toBe(11);
    expect(dayDiff(today, plusDays(today, 3))).toBe(3);
  });
});
