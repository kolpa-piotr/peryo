import { describe, expect, it } from 'vitest';
import { addDays } from '../lib/dates';
import { predict } from '../engine/predict';
import { build } from '../engine/testkit';
import { CATALOG } from '../data/products';
import { DEFAULT_AI_SHARING, type Dose, type SexLog } from '../data/types';
import { buildFacts, type FactInput } from './facts';
import { checkAnalysis, checkAsk, checkTip, numbersIn, parseJson } from './validate';
import { AiError, askPeryo, makeAnalysis, makeTip, type Caller } from './client';
import { userMessage } from './prompt';

function history() {
  const h = build('2026-06-01', Array(5).fill(28));
  for (let i = 0; i < 5; i++) {
    h.on(i, 1, { cramps: 7, reliefTried: ['heat'], reliefHelped: 'yes' });
    h.on(i, 2, { cramps: 5 });
    for (let d = -4; d <= -1; d++) h.on(i, d, { mood: { low: 5 } });
  }
  const today = addDays(h.last, 20);
  h.days.set(addDays(today, -2), { ...(h.days.get(addDays(today, -2)) ?? { date: addDays(today, -2) }), note: 'Felt tired at work, call with Anna' });
  h.days.set(addDays(today, -3), { ...(h.days.get(addDays(today, -3)) ?? { date: addDays(today, -3) }), note: 'very dark thoughts', noteFlagged: true });
  const doses: Dose[] = [0, 1, 2].map((i) => ({ id: `d${i}`, productId: 'dolormin_frauen', time: 0, date: h.date(i, 1), count: 1, helped: 'yes' }));
  const sex: SexLog[] = [{ id: 's1', date: addDays(today, -5), kind: 'partner' }];
  const input: FactInput = {
    p: predict(h.days.values(), { lifeStage: 'cycling' }, today), days: h.days, sex, doses, products: CATALOG,
    profile: { lifeStage: 'cycling' }, sharing: DEFAULT_AI_SHARING, today,
  };
  return { h, today, input };
}

describe('facts sent to the AI', () => {
  it('contain no dates and no medicine names', () => {
    const { input } = history();
    const all = buildFacts(input).map((f) => f.text).join('\n');
    expect(all).not.toMatch(/\d{4}-\d\d-\d\d/);
    expect(all).not.toMatch(/Dolormin|ibuprofen|naproxen/i);
    expect(all).toMatch(/Your painkiller usually helped with cramps/);
    expect(all).toMatch(/Low mood came up in the days before your period in 5 of your last 5 cycles/);
    expect(all).toMatch(/are usually tougher, mainly low mood/);
  });

  it('respect the sharing switches; flagged notes are never sent', () => {
    const { input } = history();
    const off = buildFacts(input).map((f) => f.text).join('\n');
    expect(off).not.toMatch(/Your note/);
    expect(off).toMatch(/Sex logged on 1 day /);
    expect(off).toMatch(/Life stage/);
    const on = buildFacts({ ...input, sharing: { profile: false, sex: false, notes: true } }).map((f) => f.text).join('\n');
    expect(on).toMatch(/Felt tired at work/);
    expect(on).not.toMatch(/dark thoughts/);
    expect(on).not.toMatch(/Sex logged|Life stage/);
  });
});

describe('validator', () => {
  const facts = [
    { id: 'F1', text: 'Most likely cycle length: 28 days, from 5 logged cycles.' },
    { id: 'F2', text: 'Pattern: low mood shows up in the days before your period in 4 of 5 recent cycles.' },
  ];
  const good = {
    headline: 'A steady 28-day rhythm', summary: 'Your cycles usually run about 28 days.',
    points: [{ text: 'Low mood often shows up before your period — 4 of 5 cycles.', facts: ['F2'] }],
    forecast: 'The days before your next period are usually the tougher ones.', tryThis: [{ text: 'Plan quieter evenings in the days before your period.', facts: ['F2'] }],
  };

  it('accepts a clean answer', () => expect(checkAnalysis(good, facts).ok).toBe(true));

  it('rejects invented numbers, uncited numbers and unknown fact ids', () => {
    expect(checkAnalysis({ ...good, summary: 'Your cycles run about 30 days.' }, facts).problems.join()).toMatch(/number 30/);
    expect(checkAnalysis({ ...good, points: [{ text: 'In 4 of 5 cycles.', facts: ['F1'] }] }, facts).problems.join()).toMatch(/number 4/);
    expect(checkAnalysis({ ...good, points: [{ text: 'Low mood.', facts: ['F9'] }] }, facts).problems.join()).toMatch(/unknown facts F9/);
    expect(checkAnalysis({ ...good, summary: 'Three of your cycles were long.' }, facts).ok).toBe(false);
  });

  it.each([
    ['Ibuprofen can help with cramps.', 'medicine'],
    ['Try 400 mg on day one.', 'doses'],
    ['Take your painkiller before the cramps start.', 'painkiller'],
    ['This could be endometriosis.', 'condition'],
    ['Days after the fertile window are safe days.', 'contraception'],
    ['Your period will definitely come on time.', 'certain'],
    ['Expect it around 4 March.', 'date'],
  ])('blocks: %s', (text, why) => {
    expect(checkAnalysis({ ...good, summary: text }, facts).problems.join(' ')).toMatch(new RegExp(why === 'certain' ? 'certain' : why));
  });

  it('tip and ask', () => {
    expect(checkTip({ text: 'The days before your period are usually tougher.', facts: ['F2'] }, facts).ok).toBe(true);
    expect(checkTip({ text: 'Hard week ahead.', facts: [] }, facts).ok).toBe(false);
    expect(checkAsk({ answer: 'In 3 days? Hard to say from 28-day cycles.', facts: [], outOfScope: false }, facts, 'Will it come in 3 days?').ok).toBe(true);
  });

  it('parses fenced JSON and counts number words', () => {
    expect(parseJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJson('nope')).toBeUndefined();
    expect(numbersIn('four of five, a day or two, 2.5')).toEqual([2.5, 4, 5]);
  });
});

describe('client flow', () => {
  const facts = [{ id: 'F1', text: 'Most likely cycle length: 28 days.' }, { id: 'F2', text: 'Days 5 to 8 from today are usually tougher, mainly low mood.' }];
  const goodTip = JSON.stringify({ text: 'The coming week may feel heavier on mood — plan something gentle.', facts: ['F2'] });

  it('retries once with the problems listed, then uses the answer', async () => {
    const seen: string[] = [];
    let n = 0;
    const call: Caller = async (_k, _s, user) => { seen.push(user); return { text: n++ === 0 ? '{"text":"In 9 days","facts":["F2"]}' : goodTip, model: 'm' }; };
    const r = await makeTip(call, facts, 'tip:x');
    expect(r.insight.source).toBe('ai');
    expect(seen[1]).toMatch(/broke these rules.*number 9/);
  });

  it('falls back to fixed text after two failures, and when offline', async () => {
    const bad: Caller = async () => ({ text: '{"text":"Take ibuprofen.","facts":["F2"]}', model: 'm' });
    const r = await makeTip(bad, facts, 'tip:x');
    expect(r.insight.source).toBe('template');
    expect((r.insight.body as { text: string }).text).toMatch(/usually tougher/);
    const off: Caller = async () => { throw new AiError('offline'); };
    const a = await makeAnalysis(off, facts, 'analysis:x');
    expect(a.error).toBe('offline');
    expect(a.insight.source).toBe('template');
    expect(a.insight.body.forecast).toMatch(/usually tougher/);
  });

  it('Ask Peryo sends her question and falls back politely', async () => {
    let user = '';
    const call: Caller = async (_k, _s, u) => { user = u; return { text: '{"answer":"Usually about 28 days.","facts":["F1"],"outOfScope":false}', model: 'm' }; };
    const r = await askPeryo(call, facts, 'How long are my cycles?');
    expect(r.ai).toBe(true);
    expect(user).toMatch(/QUESTION: How long are my cycles\?/);
    const fail: Caller = async () => ({ text: 'garbage', model: 'm' });
    expect((await askPeryo(fail, facts, 'x')).ai).toBe(false);
  });

  it('the user message lists every fact', () => {
    expect(userMessage('tip', facts)).toMatch(/F1: Most likely[\s\S]*F2: Days 5 to 8/);
  });
});
