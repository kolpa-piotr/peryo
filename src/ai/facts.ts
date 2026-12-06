/**
 * The facts the AI may use (written to her as "you", so the fixed fallback can show them as they are) — built in code from her logs, de-identified before anything leaves the device.
 *
 *  - No dates: everything is relative ("in 12 days", "day 3 of her period").
 *  - No names, no device or account info, no medicine names (a painkiller is just "your painkiller").
 *  - Sex log, life stage and notes only when switched on in You → AI; a note that tripped the crisis scan never.
 *  - Every fact has an id; the AI must cite ids, and every number it writes must appear in a cited fact.
 */
import { addDays, diffDays, type ISODate } from '../lib/dates';
import type { AiSharing, DayLog, Dose, Profile, SexLog } from '../data/types';
import { RELIEF_TRIED } from '../data/types';
import type { Prediction } from '../engine/predict';
import { findPatterns, phaseRates, type Symptom } from '../engine/patterns';
import { forecastCycles, outlook, planner, type OutlookSymptom } from '../engine/forecast';
import { certainty } from '../engine/certainty';
import { crampsByPeriodDay, whatHelped } from '../engine/painRelief';
import type { Product } from '../data/products';

export interface Fact { id: string; text: string }

export interface FactInput {
  p: Prediction;
  days: Map<ISODate, DayLog>;
  sex: SexLog[];
  doses: Dose[];
  products: Product[];
  profile: Profile;
  sharing: AiSharing;
  today: ISODate;
}

export const SYMPTOM_WORDS: Record<OutlookSymptom, string> = {
  cramps: 'strong cramps',
  lower_back: 'lower back pain',
  headache: 'headache',
  breasts: 'tender breasts',
  mood_low: 'low mood',
  irritability: 'irritability',
  anxiety: 'anxiety',
  acne: 'breakouts',
  legs: 'leg pain',
  heavy: 'heavy bleeding',
};

const PATTERN_WORDS: Partial<Record<Symptom, string>> = {
  cramps: 'cramps', lower_back: 'lower back pain', headache: 'headaches', legs: 'leg pain', breasts: 'tender breasts', acne: 'breakouts',
  mood_low: 'low mood', mood_irritability: 'irritability', mood_anxiety: 'anxiety', mood_swings: 'mood swings',
};

const PHASE_WORDS = { period: 'during the period', before: 'between the period and the fertile days', egg: 'around egg release', after: 'in the days before the next period' } as const;

const RELIEF_WORDS: Record<string, string> = { heat: 'heat', rest: 'rest', movement: 'gentle movement', painkiller: 'your painkiller', other: 'something else you tried' };

const rel = (today: ISODate, d: ISODate) => {
  const n = diffDays(today, d);
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 0 ? `in ${n} days` : `${-n} days ago`;
};
const span = (today: ISODate, a: ISODate, b: ISODate) => `${diffDays(today, a)} to ${diffDays(today, b)} days from today`;

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

export function buildFacts(x: FactInput): Fact[] {
  const out: Fact[] = [];
  const add = (text: string) => { out.push({ id: `F${out.length + 1}`, text }); };
  const { p, today } = x;

  if (x.sharing.profile) {
    const stage: Record<string, string> = {
      cycling: 'natural cycles, no hormonal contraception', hormonal_contraception: 'hormonal contraception (bleeds, no fertile window)',
      stopped_contraception: 'recently stopped hormonal contraception', pregnant: 'pregnant', postpartum: 'after giving birth', perimenopause: 'perimenopause',
    };
    add(`Life stage: ${stage[x.profile.lifeStage] ?? x.profile.lifeStage}.`);
  }

  if (p.status !== 'ok') {
    add(p.status === 'paused' ? 'Predictions are paused for this life stage.' : 'Not enough period logs yet for predictions.');
    return out;
  }

  const usable = p.cycles.filter((c) => !c.missedLogSuspect).slice(-6);
  const lens = usable.map((c) => c.length);
  add(`Your cycle is most likely ${Math.round(p.cycleLength)} days long, based on ${p.cyclesUsed} logged cycles (${p.confidence} confidence).`);
  if (lens.length >= 2) add(Math.min(...lens) === Math.max(...lens)
    ? `Your recent cycles were all ${lens[0]} days long.`
    : `Your recent cycles ranged from ${Math.min(...lens)} to ${Math.max(...lens)} days.`);
  add(`Your period usually lasts ${p.periodLength} days.`);
  if (p.cycleDay) add(`You’re on day ${p.cycleDay} of your cycle${p.phase && !p.hideFertility ? `, ${PHASE_WORDS[p.phase]}` : ''}.`);
  if (p.lateByDays) add(`Your period is ${p.lateByDays} days later than expected. Peryo doesn’t guess a new date while it’s late; the forecast resets on the day it starts.`);
  else if (p.nextStart && p.rangeStart && p.rangeEnd) add(`Your next period is most likely ${rel(today, p.nextStart)} (somewhere ${span(today, p.rangeStart, p.rangeEnd)}).`);
  if (!p.hideFertility && p.fertileStart && p.fertileEnd && p.fertileEnd >= today) {
    add(`Your estimated fertile window: ${span(today, p.fertileStart > today ? p.fertileStart : today, p.fertileEnd)}. This is an estimate, not contraception.`);
  }
  if (p.mayBeIrregular) add('Cycles may be irregular for a while after stopping hormonal contraception.');

  const c = certainty(p, x.profile);
  if (c?.better.id === 'after') add(`The forecast becomes more reliable after ${c.better.periods} more ${c.better.periods === 1 ? 'period is' : 'periods are'} logged.`);
  else if (c?.better.id === 'steadier') add('Because your cycles vary, the forecast window stays wide — that’s normal and honest, not a fault.');

  const fc = p.lateByDays ? [] : forecastCycles(p, today, 6).slice(1, 4);
  if (fc.length) add(`After that, periods most likely come in about ${list(fc.map((f) => String(diffDays(today, f.start))))} days — the further ahead, the less certain.`);

  // Patterns across cycles
  const pat = findPatterns(p.cycles, x.days);
  for (const q of pat.patterns) {
    const w = PATTERN_WORDS[q.symptom] ?? q.symptom;
    add(q.status === 'consistent'
      ? `${cap(w)} came up in the days before your period in ${q.cyclesElevated} of your last ${q.cyclesEligible} cycles.`
      : `${cap(w)} has started to come up before your period in some recent cycles.`);
  }

  // Phase rates (incl. desire only with the sex log shared)
  if (!p.hideFertility) {
    const { rates, cyclesUsed } = phaseRates(p.cycles, x.days, x.sharing.sex ? x.sex : []);
    if (cyclesUsed >= 2) {
      const words: Record<string, string> = { cramps: 'cramps', lower_back: 'lower back pain', mood_low: 'low mood', breasts: 'tender breasts', desire: 'higher desire' };
      for (const [sym, byPhase] of Object.entries(rates)) {
        const top = Object.entries(byPhase).filter(([, v]) => (v ?? 0) >= 0.3).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))[0];
        if (top) add(`You log ${words[sym] ?? sym} most often ${PHASE_WORDS[top[0] as keyof typeof PHASE_WORDS]} (on ${Math.round((top[1] ?? 0) * 100)}% of logged days then).`);
      }
    }
  }

  // Coming days
  const o = outlook(p, x.days, today, 30);
  for (const d of o.slice(0, 2)) {
    const lk = d.chances.filter((c) => c.p >= 0.5 && c.hits >= 2).slice(0, 3);
    if (lk.length) add(`${d.date === today ? 'Today' : 'Tomorrow'}, going by the same cycle day before, often brings ${list(lk.map((c) => `${SYMPTOM_WORDS[c.symptom]} (${c.hits} of ${c.of} cycles)`))}.`);
  }
  for (const r of planner(o)) {
    if (r.kind !== 'light' && r.kind !== 'easier') continue;
    const a = diffDays(today, r.from), b = diffDays(today, r.to);
    const when = a === 0 ? (b === 0 ? 'Today' : b === 1 ? 'Today and tomorrow' : `Today and the next ${b} days`)
      : a === b ? `The day ${a} days from today` : `Days ${a} to ${b} from today`;
    add(r.kind === 'light'
      ? `${when} ${b === 0 && a === 0 ? 'is' : 'are'} usually tougher, mainly ${list(r.why.map((s) => SYMPTOM_WORDS[s]))}.`
      : `${when} ${b === 0 && a === 0 ? 'is' : 'are'} usually easier.`);
  }

  // Cramps by period day + what helped (painkillers stay generic)
  const cb = crampsByPeriodDay(p.periods, x.days);
  const worst = [...cb.byDay].filter((d) => d.n >= 2).sort((a, b) => b.avg - a.avg)[0];
  if (worst && worst.avg >= 3) add(`Cramps are usually worst on day ${worst.day} of your period (average ${Math.round(worst.avg)} out of 10).`);
  const labels = Object.fromEntries(RELIEF_TRIED.map((k) => [k, RELIEF_WORDS[k]])) as Record<(typeof RELIEF_TRIED)[number], string>;
  const helped = whatHelped(x.days.values(), x.doses, x.products, labels)
    .filter((h) => h.times >= 2)
    .map((h) => ({ ...h, label: h.key.startsWith('pk:') ? 'your painkiller' : h.label }));
  const seen = new Set<string>();
  for (const h of helped) {
    if (seen.has(h.label)) continue;
    seen.add(h.label);
    const verdict = h.score >= 0.7 ? 'usually helped' : h.score >= 0.4 ? 'helped partly' : 'rarely helped';
    add(`${cap(h.label)} ${verdict} with cramps (you rated it ${h.times} times).`);
    if (seen.size >= 4) break;
  }

  if (x.sharing.sex) {
    const since = addDays(today, -60);
    const n = new Set(x.sex.filter((s) => s.date >= since && s.kind !== 'none').map((s) => s.date)).size;
    if (n) add(`Sex logged on ${n} day${n === 1 ? "" : "s"} in the last 60 days.`);
  }

  if (x.sharing.notes) {
    const notes = [...x.days.values()]
      .filter((d) => d.note && !d.noteFlagged && d.date >= addDays(today, -45))
      .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
    for (const d of notes) add(`Your note from ${rel(today, d.date)}: "${d.note!.slice(0, 200).replace(/\s+/g, ' ')}"`);
  }
  return out;
}
