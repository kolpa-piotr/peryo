/**
 * Ask Peryo — instant answers, computed in code from her own logs. No AI, no waiting.
 * Used for the four suggested questions and for typed questions that clearly mean the same thing.
 *
 * Every answer has the same shape, so it is useful even with little data:
 *   1. the direct answer (or an honest "can't tell yet" + why),
 *   2. what her own logs show,
 *   3. well-established general knowledge (labelled as general),
 *   4. what to do / when it gets better / when to see someone.
 * General copy follows NHS and RCOG patient guidance; it never names a medicine, dose or diagnosis.
 */
import { diffDays, fmtDay, fmtRange, type ISODate } from '../lib/dates';
import type { DayLog, Dose, Profile } from '../data/types';
import type { Product } from '../data/products';
import type { Prediction } from '../engine/predict';
import { certainty } from '../engine/certainty';
import { planner, type OutlookDay, type OutlookSymptom } from '../engine/forecast';
import { findPatterns, windowsFor } from '../engine/patterns';
import { crampsByPeriodDay, whatHelped } from '../engine/painRelief';
import { betterText, reasonText } from '../ui/Certainty';
import { SYMPTOM_WORDS } from './facts';
import { t } from '../strings';

export type QuickId = 'next' | 'tough' | 'cramps' | 'mood';

export type Visual =
  | { kind: 'window'; today: ISODate; from: ISODate; to: ISODate; likely?: ISODate }
  | { kind: 'ranges'; items: { tone: 'light' | 'easier' | 'period'; from: ISODate; when: string; what: string }[] }
  | { kind: 'bars'; items: { label: string; score: number; times: number }[] };

export interface Section { label: string; text: string }
export interface QuickAnswer { id: QuickId; answer: string; sections: Section[]; visual?: Visual }

export interface QuickInput {
  p: Prediction;
  days: Map<ISODate, DayLog>;
  doses: Dose[];
  products: Product[];
  profile: Profile;
  outlook: OutlookDay[];
  today: ISODate;
}

export const QUICK_QUESTIONS: { id: QuickId; q: string }[] = [
  { id: 'next', q: 'When is my next period?' },
  { id: 'tough', q: 'Which days this month will be tough?' },
  { id: 'cramps', q: 'What usually helps my cramps?' },
  { id: 'mood', q: 'Why do I feel low before my period?' },
];

/** Typed questions that clearly mean one of the four get the same instant answer. */
export function matchQuick(q: string): QuickId | null {
  const s = q.toLowerCase();
  if (/\b(cramp|cramps|period pain|tummy pain|stomach pain|pain relief|what helps.*pain|pain.*help)/.test(s)) return 'cramps';
  if (/\b(low|sad|down|moody|mood|cry|crying|irritab|anxious|anxiety|emotional|depress)/.test(s) && !/\bpain\b/.test(s)) return 'mood';
  const toughWord = /\b(tough|hard|bad|worst|difficult|rough|easy|easier|good)\b/.test(s);
  if ((toughWord && /\b(day|days|week|weeks|month)\b/.test(s)) || /\b(plan|planning)\b.*\b(week|month|days)\b/.test(s)) return 'tough';
  if (/\b(next|when|due|late|start|come|coming)\b.*\bperiod\b|\bperiod\b.*\b(due|late|start|come|coming|when)\b/.test(s)) return 'next';
  return null;
}

const L = { answer: '', yours: 'From your logs', general: 'In general', helps: 'What tends to help', better: 'Gets better when', see: 'When to see someone' };
const words = (xs: OutlookSymptom[]) => xs.slice(0, 2).map((x) => SYMPTOM_WORDS[x]).join(' and ');
const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const cyclesWithCheckIns = (x: QuickInput) => windowsFor(x.p.cycles, x.days).length;

export function quickAnswer(id: QuickId, x: QuickInput): QuickAnswer {
  switch (id) {
    case 'next': return nextPeriod(x);
    case 'tough': return toughDays(x);
    case 'cramps': return cramps(x);
    case 'mood': return mood(x);
  }
}

function nextPeriod(x: QuickInput): QuickAnswer {
  const { p, today, profile } = x;
  if (p.status === 'paused') return { id: 'next', answer: p.pausedReason === 'pregnant' ? t.today.paused.pregnant : t.today.paused.postpartum, sections: [] };
  if (p.status !== 'ok' || !p.rangeStart || !p.rangeEnd || !p.nextStart) {
    return { id: 'next', answer: 'Peryo can’t say yet — it needs the first day of a period to start from.', sections: [{ label: L.better, text: 'Tap + and choose Period on the first day you bleed. A first estimate appears straight away and gets better with every period.' }] };
  }
  const c = certainty(p, profile)!;
  const hormonal = profile.lifeStage === 'hormonal_contraception';
  const yours: Section = { label: `How sure: ${t.certainty.level[c.level]}`, text: c.reasons.map(reasonText).join(' ') };
  const better: Section = { label: L.better, text: betterText(c, hormonal).join(' ') };
  if (p.lateByDays) {
    return {
      id: 'next',
      answer: `It’s ${p.lateByDays === 1 ? '1 day' : `${p.lateByDays} days`} later than expected, so it could start any day. Peryo won’t guess a new date.`,
      sections: [yours, { label: L.general, text: 'A cycle that runs a few days long now and then is common — stress, illness, travel, poor sleep or big changes in exercise or weight can shift it. If there’s any chance of pregnancy, a test can settle it.' }, better],
    };
  }
  const n = diffDays(today, p.nextStart);
  const inN = n <= 0 ? 'any day now' : n === 1 ? 'tomorrow' : `in about ${n} days`;
  return {
    id: 'next',
    answer: `Most likely around ${fmtDay(p.nextStart)} (${inN}) — somewhere between ${fmtRange(p.rangeStart, p.rangeEnd)}.`,
    sections: [yours, better],
    visual: { kind: 'window', today, from: p.rangeStart, to: p.rangeEnd, likely: p.nextStart },
  };
}

function toughDays(x: QuickInput): QuickAnswer {
  const month = x.outlook.slice(0, 30);
  const plan = planner(month);
  const known = month.filter((d) => d.coverage >= 2).length;
  const have = cyclesWithCheckIns(x);
  const items: Extract<Visual, { kind: 'ranges' }>['items'] = [];
  for (const r of plan) {
    if (r.kind === 'light') items.push({ tone: 'light', from: r.from, when: fmtRange(r.from, r.to), what: r.why.length ? `mainly ${words(r.why)}` : 'usually tougher' });
    else if (r.kind === 'easier' && diffDays(r.from, r.to) >= 2) items.push({ tone: 'easier', from: r.from, when: fmtRange(r.from, r.to), what: 'usually easier' });
  }
  const period = x.p.status === 'ok' && x.p.rangeStart && x.p.rangeEnd && !x.p.lateByDays && diffDays(x.today, x.p.rangeStart) <= 30
    ? { tone: 'period' as const, from: x.p.rangeStart, when: fmtRange(x.p.rangeStart, x.p.rangeEnd), what: 'period likely' } : null;

  if (known < 7) {
    return {
      id: 'tough',
      answer: `Peryo can’t tell yet which days are hard for you — it needs daily check-ins across 2 cycles to compare, and it has ${have === 0 ? 'none yet' : have === 1 ? '1 so far' : `${have}`}.`,
      sections: [
        ...(period ? [{ label: 'What Peryo does know', text: `Your period is likely ${period.when}.` }] : []),
        { label: L.general, text: 'For many people the hardest stretch is the few days before a period (mood, tiredness, tender breasts) and its first 1–2 days (cramps, heavier flow).' },
        { label: L.better, text: 'Check in daily, even a quick tap counts. After 2 cycles your tough and easy days show up here and on the Next 2 weeks strip.' },
      ],
      visual: period ? { kind: 'ranges', items: [period] } : undefined,
    };
  }
  const light = items.filter((i) => i.tone === 'light');
  const all = [...items, ...(period ? [period] : [])].sort((a, b) => (a.from < b.from ? -1 : 1));
  return {
    id: 'tough',
    answer: light.length
      ? `Keep it lighter on ${light.map((l) => `${l.when} (${l.what})`).join(', and ')}.`
      : 'Nothing in the next month stands out as tough in your past cycles.',
    sections: [
      { label: L.yours, text: `Based on how the same days went in your last ${have} ${have === 1 ? 'cycle' : 'cycles'}. Tap any day on the strip to see the chances.` },
      { label: L.helps, text: 'Book demanding things on the easier days, and keep sleep, food and plans simple on the tougher ones.' },
    ],
    visual: all.length ? { kind: 'ranges', items: all.slice(0, 5) } : undefined,
  };
}

function cramps(x: QuickInput): QuickAnswer {
  const helped = whatHelped(x.days.values(), x.doses, x.products, t.checkin.reliefTried).filter((h) => h.times >= 1);
  const byDay = crampsByPeriodDay(x.p.periods, x.days);
  const worst = byDay.byDay.length ? byDay.byDay.reduce((a, b) => (b.avg > a.avg ? b : a)) : null;
  const sections: Section[] = [];
  let answer: string;
  if (helped.length) {
    const top = helped[0];
    const how = top.score >= 0.75 ? 'helped most of the time' : top.score >= 0.4 ? 'helped some of the time' : 'didn’t help much';
    answer = top.score >= 0.4
      ? `${top.label} works best for you so far — it ${how} (rated ${times(top.times)}).`
      : `Nothing you’ve rated has helped much yet (best so far: ${top.label}, rated ${times(top.times)}).`;
  } else {
    answer = 'You haven’t rated anything yet, so Peryo can’t tell what works for you.';
  }
  if (worst && worst.avg >= 1) sections.push({ label: L.yours, text: `Your cramps are usually worst on day ${worst.day} of your period (about ${Math.round(worst.avg)}/10 across ${byDay.periodsUsed === 1 ? '1 period' : `${byDay.periodsUsed} periods`}). Having heat ready from the evening before helps.` });
  sections.push({ label: L.general, text: 'Heat on the lower tummy or back (a hot-water bottle or heat patch), gentle movement like walking or stretching, rest and a warm bath help many people. For painkillers, your pack’s leaflet or a pharmacist is the right guide.' });
  if (!helped.length) sections.push({ label: L.better, text: 'On period days the check-in asks what you tried and whether it helped. After a couple of periods this shows your best options.' });
  sections.push({ label: L.see, text: 'If the pain stops you doing normal things most months, or nothing helps, a gynaecologist can help — that’s not something you have to put up with. Peryo will flag it if that pattern shows up.' });
  return { id: 'cramps', answer, sections, visual: helped.length ? { kind: 'bars', items: helped.slice(0, 5) } : undefined };
}

function mood(x: QuickInput): QuickAnswer {
  const pr = findPatterns(x.p.cycles, x.days);
  const low = pr.all.find((p) => p.symptom === 'mood_low');
  const other = pr.all.filter((p) => p.symptom.startsWith('mood_') && p.symptom !== 'mood_low' && p.status === 'consistent');
  let yours: string;
  if (pr.eligibleCycles < 2) {
    yours = `Peryo can’t see your own pattern yet — it needs check-ins in the week before and the week after your period in 2 cycles (${pr.eligibleCycles === 0 ? 'none so far' : '1 so far'}).`;
  } else if (low) {
    yours = `Your logs show it too: low mood rose in the week before your period in ${low.cyclesElevated} of your last ${pr.eligibleCycles} cycles${other.length ? `, along with ${other.map((o) => o.symptom.slice(5)).join(' and ')}` : ''}.`;
  } else {
    yours = `In your last ${pr.eligibleCycles} cycles, low mood didn’t clearly rise before your period — so on low days, sleep, stress or other things may matter more than your cycle.`;
  }
  return {
    id: 'mood',
    answer: 'Mostly hormones: oestrogen and progesterone fall in the days before your period, and that drop affects the brain chemicals that steady mood, like serotonin.',
    sections: [
      { label: L.yours, text: yours },
      { label: L.general, text: 'Feeling low, irritable, tearful or tired that week is very common, and it usually lifts within a few days of the period starting.' },
      { label: L.helps, text: 'Regular sleep, daylight and movement, eating regularly, less alcohol and caffeine that week, and planning a lighter few days. The Next 2 weeks strip shows when that week is coming.' },
      { label: L.see, text: 'If it’s strong enough to affect work, relationships or how you see yourself, talk to a doctor — it’s common and treatable, and your logs help show the pattern. If you ever feel unsafe, Crisis help in You has numbers to call any time.' },
    ],
  };
}
