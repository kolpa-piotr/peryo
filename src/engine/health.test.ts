/**
 * Golden set of synthetic histories (spec: "every rule and AI check tested before real data").
 * Each rule is tested firing AND not firing on a near miss, so persistence thresholds stay honest.
 */
import { describe, expect, it } from 'vitest';
import { addDays } from '../lib/dates';
import type { Dose, Profile, SexLog } from '../data/types';
import { predict } from './predict';
import { crisisFlag, healthNotes, type NoteId } from './health';
import { build, type History } from './testkit';
import { healthyPerson } from './realism';

const P: Profile = { lifeStage: 'cycling', age: 27 };

function notes(h: History, today: string, opts: { profile?: Profile; sex?: SexLog[]; doses?: Dose[] } = {}) {
  const profile = opts.profile ?? P;
  const pred = predict(h.days.values(), profile, today);
  return healthNotes({ days: h.days, sex: opts.sex ?? [], doses: opts.doses ?? [], profile, pred, today });
}
const ids = (h: History, today: string, opts?: Parameters<typeof notes>[2]) => notes(h, today, opts).map((n) => n.id);
const has = (h: History, today: string, id: NoteId, opts?: Parameters<typeof notes>[2]) => ids(h, today, opts).includes(id);
let sid = 0;
const sexLog = (date: string, extra: Partial<SexLog>): SexLog => ({ id: `s${sid++}`, date, kind: 'partner', ...extra });

describe('golden: calm histories raise nothing', () => {
  it('six regular 28-day cycles with daily check-ins', () => {
    const h = build('2026-01-01', Array(6).fill(28));
    expect(ids(h, h.date(6, 10))).toEqual([]);
  });
  it('normal variation 26–32 days', () => {
    const h = build('2026-01-01', [26, 30, 28, 32, 27, 29]);
    expect(ids(h, h.date(6, 8))).toEqual([]);
  });
  it('period cramps on days 1–2 and the day before are normal', () => {
    const h = build('2026-01-01', [28, 28, 28]);
    for (const i of [0, 1, 2]) { h.on(i, 1, { cramps: 7 }); h.on(i, 2, { cramps: 5 }); h.on(i, -1, { cramps: 4 }); }
    expect(ids(h, h.date(3, 3))).toEqual([]);
  });
});

describe('bleeding and cycle pattern', () => {
  it('cycles under 24 days in 2 of the last 3 → check', () => {
    const h = build('2026-01-01', [28, 22, 22]);
    expect(has(h, h.date(3, 5), 'cycle_short')).toBe(true);
  });
  it('one short cycle of 22 is not enough', () => {
    const h = build('2026-01-01', [28, 28, 22]);
    expect(has(h, h.date(3, 5), 'cycle_short')).toBe(false);
  });
  it('cycles over 38 days in 2 of 3 → check', () => {
    const h = build('2026-01-01', [28, 40, 41]);
    expect(has(h, h.date(3, 5), 'cycle_long')).toBe(true);
  });
  it('paused on hormonal contraception', () => {
    const h = build('2026-01-01', [28, 22, 22]);
    expect(has(h, h.date(3, 5), 'cycle_short', { profile: { lifeStage: 'hormonal_contraception' } })).toBe(false);
  });
  it('no period for 90+ days → check; 60+ at age 42 → info', () => {
    const h = build('2026-01-01', [28, 28]);
    expect(notes(h, addDays(h.last, 95)).find((n) => n.id === 'no_period')?.level).toBe('check');
    expect(notes(h, addDays(h.last, 65), { profile: { lifeStage: 'cycling', age: 42 } }).find((n) => n.id === 'no_period')?.level).toBe('info');
  });
  it('pregnant: no cycle notes even after a long gap', () => {
    const h = build('2026-01-01', [28, 28]);
    expect(ids(h, addDays(h.last, 120), { profile: { lifeStage: 'pregnant' } })).toEqual([]);
  });
  it('one 9-day period → info; an 11-day period → check', () => {
    const today = '2026-04-20';
    expect(notes(build('2026-01-01', [28, { length: 28, period: 9 }, 28]), today).find((n) => n.id.startsWith('long_bleed'))?.id).toBe('long_bleed_once');
    expect(notes(build('2026-01-01', [28, { length: 28, period: 11 }, 28]), today).find((n) => n.id.startsWith('long_bleed'))?.id).toBe('long_bleed');
  });
  it('heavy signs + "affected my day" → heavy; twice → heavy_repeat', () => {
    const h = build('2026-01-01', [28, 28, 28]);
    h.on(1, 1, { heavySigns: ['hourly'], impact: true });
    expect(has(h, h.date(3, 5), 'heavy')).toBe(true);
    h.on(2, 2, { heavySigns: ['clots'], impact: true });
    expect(has(h, h.date(3, 5), 'heavy_repeat')).toBe(true);
  });
  it('heavy signs without impact raise nothing (NICE: interferes with life)', () => {
    const h = build('2026-01-01', [28, 28]).on(1, 1, { heavySigns: ['hourly'] });
    expect(ids(h, h.date(2, 5))).toEqual([]);
  });
  it('spotting between periods in 2 cycles → check; in 1 cycle → nothing', () => {
    const h = build('2026-01-01', [28, 28, 28]).on(1, 14, { flow: 'spotting' });
    expect(has(h, h.date(3, 5), 'between_periods')).toBe(false);
    h.on(2, 15, { flow: 'spotting' });
    expect(has(h, h.date(3, 5), 'between_periods')).toBe(true);
  });
  it('spotting right before or after a period does not count', () => {
    const h = build('2026-01-01', [28, 28, 28]).on(1, -1, { flow: 'spotting' }).on(2, 6, { flow: 'spotting' });
    expect(has(h, h.date(3, 5), 'between_periods')).toBe(false);
  });
  it('at 45+, one bleed between periods → check', () => {
    const h = build('2026-01-01', [28, 28]).on(1, 14, { flow: 'spotting' });
    expect(has(h, h.date(2, 5), 'between_45', { profile: { lifeStage: 'cycling', age: 46 } })).toBe(true);
  });
  it('bleeding after sex, even once → check', () => {
    const h = build('2026-01-01', [28, 28]);
    expect(has(h, h.date(2, 5), 'after_sex', { sex: [sexLog(h.date(1, 12), { bleedingAfter: true })] })).toBe(true);
  });
  it('URGENT: late period + unusual bleeding + tummy pain', () => {
    const h = build('2026-01-01', [28, 28, 28, 28]);
    const today = addDays(h.last, 36);
    h.days.set(today, { date: today, flow: 'spotting', cramps: 6 });
    expect(notes(h, today)[0]).toMatchObject({ id: 'urgent_late_bleed_pain', level: 'urgent' });
  });
  it('not urgent when the period is not late', () => {
    const h = build('2026-01-01', [28, 28, 28, 28]);
    const today = addDays(h.last, 14);
    h.days.set(today, { date: today, flow: 'spotting', cramps: 6 });
    expect(has(h, today, 'urgent_late_bleed_pain')).toBe(false);
  });
});

describe('pain', () => {
  it('pain on non-period days in 2 cycles → check', () => {
    const h = build('2026-01-01', [28, 28, 28]).on(0, 15, { cramps: 5 }).on(1, 16, { cramps: 6 });
    expect(has(h, h.date(3, 5), 'pain_outside')).toBe(true);
  });
  it('in 1 cycle only → nothing', () => {
    const h = build('2026-01-01', [28, 28, 28]).on(1, 16, { cramps: 6 });
    expect(has(h, h.date(3, 5), 'pain_outside')).toBe(false);
  });
  it('pain with bowel movements on 2 days → check; 1 day → nothing', () => {
    const h = build('2026-01-01', [28, 28]).on(1, 1, { otherPain: ['bowel'] });
    expect(has(h, h.date(2, 5), 'pain_bowel_urination')).toBe(false);
    h.on(1, 2, { otherPain: ['bowel'] });
    expect(has(h, h.date(2, 5), 'pain_bowel_urination')).toBe(true);
  });
  it('pain during sex: once → info, twice → check', () => {
    const h = build('2026-01-01', [28, 28]);
    expect(notes(h, h.date(2, 5), { sex: [sexLog(h.date(0, 12), { painDuring: true })] }).find((n) => n.id.startsWith('pain_sex'))?.level).toBe('info');
    expect(has(h, h.date(2, 5), 'pain_sex', { sex: [sexLog(h.date(0, 12), { painDuring: true }), sexLog(h.date(1, 12), { painDuring: true })] })).toBe(true);
  });
  it('painkillers not helping in 3 cycles in a row → check', () => {
    const h = build('2026-01-01', [28, 28, 28]);
    const doses: Dose[] = [0, 1, 2].map((i) => ({ id: `d${i}`, productId: 'dolormin_frauen', time: 0, date: h.date(i, 1), count: 2, helped: 'no' }));
    expect(has(h, h.date(3, 5), 'relief_not_helping', { doses })).toBe(true);
    expect(has(h, h.date(3, 5), 'relief_not_helping', { doses: doses.slice(1) })).toBe(false);
  });
  it('pain changed plans in 2 cycles → info only (ordinary period pain), no doctor', () => {
    const h = build('2026-01-01', [28, 28, 28]).on(0, 1, { cramps: 7, impact: true }).on(1, 1, { cramps: 8, impact: true });
    expect(has(h, h.date(3, 5), 'pain_impact')).toBe(false);
    expect(notes(h, h.date(3, 5)).find((n) => n.id === 'pain_impact_info')?.level).toBe('info');
  });
  it('severe pain that keeps disrupting days (3 of 6 cycles, ≥7/10) → check', () => {
    const h = build('2026-01-01', [28, 28, 28, 28]).on(0, 1, { cramps: 8, impact: true }).on(1, 1, { cramps: 7, impact: true }).on(2, 1, { cramps: 5, impact: true, reliefTried: ['painkiller'], reliefHelped: 'no' });
    expect(notes(h, h.date(4, 5)).find((n) => n.id === 'pain_impact')?.level).toBe('check');
  });
  it('mild pain that changed plans in 3 cycles but was never severe → still info', () => {
    const h = build('2026-01-01', [28, 28, 28, 28]).on(0, 1, { cramps: 4, impact: true }).on(1, 1, { cramps: 4, impact: true }).on(2, 1, { cramps: 5, impact: true });
    expect(has(h, h.date(4, 5), 'pain_impact')).toBe(false);
    expect(has(h, h.date(4, 5), 'pain_impact_info')).toBe(true);
  });
  it('URGENT: sudden one-sided pain in the last 3 days; not a week later', () => {
    const h = build('2026-01-01', [28, 28]).on(2, 3, { otherPain: ['one_sided_sudden'] });
    expect(notes(h, h.date(2, 4))[0]).toMatchObject({ id: 'urgent_one_sided', level: 'urgent' });
    expect(has(h, h.date(2, 10), 'urgent_one_sided')).toBe(false);
  });
});

describe('discharge', () => {
  it('fishy smell on 1 day → nothing; on 2 days within 2 weeks → check', () => {
    const h = build('2026-01-01', [28, 28]).on(2, 3, { dischargeUnusual: ['fishy'] });
    expect(has(h, h.date(2, 10), 'discharge_fishy_grey')).toBe(false);
    h.on(2, 6, { dischargeUnusual: ['fishy'] });
    expect(has(h, h.date(2, 10), 'discharge_fishy_grey')).toBe(true);
  });
  it('green or frothy on 2 days → check', () => {
    const h = build('2026-01-01', [28, 28]).on(2, 3, { dischargeUnusual: ['frothy'] }).on(2, 5, { dischargeUnusual: ['green_yellow'] });
    expect(has(h, h.date(2, 10), 'discharge_green')).toBe(true);
  });
  it('curdy + itch → info', () => {
    const h = build('2026-01-01', [28, 28]).on(2, 3, { dischargeUnusual: ['white_curdy', 'itch'] });
    expect(notes(h, h.date(2, 6)).find((n) => n.id === 'discharge_curdy')?.level).toBe('info');
  });
  it('URGENT: unusual discharge + fever + pelvic pain', () => {
    const h = build('2026-01-01', [28, 28]).on(2, 12, { dischargeUnusual: ['grey'], fever: true, cramps: 6 });
    expect(notes(h, h.date(2, 13))[0]).toMatchObject({ id: 'urgent_discharge_fever', level: 'urgent' });
  });
});

describe('breasts', () => {
  it('a lump, even once → check', () => {
    const h = build('2026-01-01', [28, 28]).on(2, 3, { breastChanges: ['lump'] });
    expect(notes(h, h.date(2, 6)).find((n) => n.id === 'breast_change')).toMatchObject({ level: 'check', items: ['lump'] });
  });
  it('hot/red → check; with fever → urgent', () => {
    const h = build('2026-01-01', [28, 28]).on(2, 3, { breastChanges: ['hot_red'] });
    expect(has(h, h.date(2, 4), 'breast_hot_red')).toBe(true);
    h.on(2, 4, { fever: true });
    expect(notes(h, h.date(2, 4))[0]).toMatchObject({ id: 'urgent_breast_fever', level: 'urgent' });
  });
  it('premenstrual tenderness in 2 of 2 cycles → info (very common)', () => {
    const h = build('2026-01-01', [28, 28, 28]);
    for (const i of [0, 1]) for (let d = -6; d <= -1; d++) h.on(i, d, { breasts: 'tender', breastSide: 'both' });
    expect(notes(h, h.date(2, 8)).find((n) => n.id === 'breast_premenstrual')?.level).toBe('info');
  });
});

describe('mood', () => {
  it('marked premenstrual low mood (5/6) in 2+ cycles → check', () => {
    const h = build('2026-01-01', [28, 28, 28]);
    for (const i of [0, 1, 2]) for (let d = -5; d <= -1; d++) h.on(i, d, { mood: { low: 5 } });
    expect(notes(h, h.date(3, 3)).find((n) => n.id === 'mood_premenstrual')).toMatchObject({ level: 'check', items: ['low'] });
  });
  it('ordinary premenstrual dip (4/6, no impact) → info, no doctor', () => {
    const h = build('2026-01-01', [28, 28, 28]);
    for (const i of [0, 1, 2]) for (let d = -5; d <= -1; d++) h.on(i, d, { mood: { low: 4 } });
    const r = notes(h, h.date(3, 3));
    expect(r.find((n) => n.id === 'mood_premenstrual')).toBeUndefined();
    expect(r.find((n) => n.id === 'mood_premenstrual_info')?.level).toBe('info');
  });
  it('low mood all cycle long → mood_all_cycle, not a premenstrual note', () => {
    const h = build('2026-01-01', [28, 28, 28]);
    for (const i of [0, 1, 2]) for (let d = 1; d <= 28; d++) h.on(i, d, { mood: { low: 5 } });
    const r = ids(h, h.date(3, 3));
    expect(r).toContain('mood_all_cycle');
    expect(r).not.toContain('mood_premenstrual');
  });
});

describe('does it nag? 300 realistic healthy histories', () => {
  it('almost nobody healthy is told to see a doctor, nobody gets an urgent note', () => {
    let check = 0, urgent = 0;
    for (let i = 1; i <= 300; i++) {
      const h = healthyPerson(i);
      const p = predict(h.days.values(), { lifeStage: 'cycling', age: 28 }, h.today);
      const r = healthNotes({ days: h.days, sex: [], doses: h.doses, profile: { lifeStage: 'cycling', age: 28 }, pred: p, today: h.today });
      if (r.some((n) => n.level === 'check')) check++;
      if (r.some((n) => n.level === 'urgent')) urgent++;
    }
    expect(urgent).toBe(0);
    expect(check).toBeLessThanOrEqual(6); // ≤2 % — only true guideline findings (e.g. cycles under 24 days)
  });
});

describe('ordering', () => {
  it('urgent comes first', () => {
    const h = build('2026-01-01', [28, 22, 22]).on(3, 2, { otherPain: ['one_sided_sudden'] });
    const r = notes(h, h.date(3, 3));
    expect(r[0].level).toBe('urgent');
    expect(r.map((n) => n.id)).toContain('cycle_short');
  });
});

describe('crisis scan (EN/DE/PL)', () => {
  it.each([
    'I want to die', 'thinking about suicide', 'I might hurt myself tonight', "don't want to live anymore",
    'ich will nicht mehr leben', 'Gedanken an Suizid', 'nie chcę żyć', 'myślę o samobójstwie', 'chce umrzec',
  ])('flags "%s"', (s) => expect(crisisFlag(s)).toBe(true));
  it.each([
    'Felt tired, early night', 'cramps killed my plans', 'dead tired after work', 'zmęczona, wcześnie spać', 'müde',
  ])('does not flag "%s"', (s) => expect(crisisFlag(s)).toBe(false));
});
