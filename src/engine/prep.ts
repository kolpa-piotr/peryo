/**
 * "Get ready" — advice ahead of time, computed in code (no AI needed, so it is instant and offline).
 *
 *  - Period: from 5 days before the likely start (or once late) through period day 3.
 *  - Egg release ("Eisprung"): from 3 days before the estimated release through the travelling day after it.
 *    Days around release can bring a one-sided twinge, mild bloating or tender breasts for many people
 *    [S NHS "ovulation pain", RCOG]; the egg lives up to about a day [S Wilcox 1995].
 *
 * Every item is built from her own logs first (what helped, which day is worst, what she felt around egg release
 * before) and falls back to general guidance. Never a medicine name, dose or timing; never "safe days".
 */
import { addDays, diffDays, fmtDay, fmtRange, type ISODate } from '../lib/dates';
import type { DayLog, Dose } from '../data/types';
import type { Product } from '../data/products';
import { lutealLength, type Prediction } from './predict';
import { findPatterns } from './patterns';
import { crampsByPeriodDay, whatHelped } from './painRelief';

export type PrepIcon = 'bag' | 'heat' | 'pill' | 'calendar' | 'mood' | 'leaf' | 'drop' | 'egg' | 'twinge' | 'shield' | 'alert';
export interface PrepItem { icon: PrepIcon; text: string; yours?: boolean }
export interface PrepCard {
  kind: 'period' | 'egg';
  /** key for the AI line: one per event */
  key: string;
  title: string;
  when: string;
  inDays: number;
  items: PrepItem[];
}

export interface PrepInput { p: Prediction; days: Map<ISODate, DayLog>; doses: Dose[]; products: Product[]; today: ISODate; reliefLabels: Record<string, string> }

const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/** Past cycles in which she logged discomfort within 2 days of that cycle's estimated egg release. */
export function eggDiscomfortHistory(p: Prediction, days: Map<ISODate, DayLog>): { hits: number; of: number } {
  const cycles = p.cycles.filter((c) => !c.missedLogSuspect).slice(-6);
  let hits = 0, of = 0;
  for (const c of cycles) {
    const egg = addDays(c.start, c.length - lutealLength(c.length));
    let logged = false, felt = false;
    // the estimate itself is ±2–3 days, so look a little wider for the explicit "mid-cycle twinge" log
    for (let k = -4; k <= 3; k++) {
      const d = days.get(addDays(egg, k));
      if (!d) continue;
      const near = k >= -2 && k <= 2;
      if (d.checkInDone || d.cramps !== undefined || d.otherPain) logged = true;
      if (d.otherPain?.includes('mid_twinge')) felt = true;
      if (near && ((d.cramps ?? 0) >= 3 || d.otherPain?.includes('lower_back') || d.breasts === 'tender' || d.breasts === 'swollen')) felt = true;
    }
    if (logged) { of++; if (felt) hits++; }
  }
  return { hits, of };
}

export function prepCards(x: PrepInput): PrepCard[] {
  const { p, today } = x;
  if (p.status !== 'ok' || !p.lastStart) return [];
  const out: PrepCard[] = [];
  const period = periodCard(x);
  if (period) out.push(period);
  const egg = eggCard(x);
  if (egg) out.push(egg);
  return out.sort((a, b) => a.inDays - b.inDays);

  function periodCard(x: PrepInput): PrepCard | null {
    const cycleDay = p.cycleDay ?? 0;
    const during = cycleDay >= 1 && cycleDay <= 3;
    const inDays = p.nextStart ? diffDays(today, p.nextStart) : 99;
    const before = !!p.lateByDays || (inDays >= 0 && inDays <= 5);
    if (!during && !before) return null;

    const helped = whatHelped(x.days.values(), x.doses, x.products, x.reliefLabels as never).filter((h) => h.times >= 1);
    const heat = helped.find((h) => h.key === 'heat');
    const pk = helped.filter((h) => h.key.startsWith('pk:') || h.key === 'painkiller').sort((a, b) => b.score - a.score)[0];
    const cramps = crampsByPeriodDay(p.periods, x.days);
    const worst = cramps.byDay.length ? cramps.byDay.reduce((a, b) => (b.avg > a.avg ? b : a)) : null;
    const heavyPeriods = p.periods.filter((pp) => !pp.seeded && hasHeavy(x.days, pp.start, pp.end)).length;
    const mood = findPatterns(p.cycles, x.days).all.find((m) => m.symptom === 'mood_low' && m.status === 'consistent');
    const items: PrepItem[] = [];

    if (before) {
      items.push({ icon: 'bag', text: heavyPeriods >= 2
        ? 'Pack pads, tampons or a cup in your bag — your first days are usually heavy, so take extra and think about period pants overnight.'
        : 'Pack pads, tampons or a cup in your bag so it can’t catch you out.', yours: heavyPeriods >= 2 });
    }
    items.push(heat && heat.score >= 0.5
      ? { icon: 'heat', text: `Heat helped you before (rated ${times(heat.times)}) — have the hot-water bottle or a heat patch ready.`, yours: true }
      : { icon: 'heat', text: 'Have heat ready — a hot-water bottle or heat patch on the tummy or back eases cramps for many people.' });
    items.push(pk && pk.score >= 0.5
      ? { icon: 'pill', text: `Your painkiller helped you before (rated ${times(pk.times)}) — check you have some at home. Your pack’s leaflet says how to take it.`, yours: true }
      : { icon: 'pill', text: 'Check you have your usual painkiller at home — your pack’s leaflet or a pharmacist says how to take it.' });
    if (worst && worst.avg >= 3 && p.nextStart) {
      const startRef = during ? p.lastStart! : p.nextStart;
      const d = addDays(startRef, worst.day - 1);
      if (d >= today) items.push({ icon: 'calendar', text: `Day ${worst.day} of your period is usually your toughest (about ${Math.round(worst.avg)}/10) — that’s around ${fmtDay(d)}. Keep that day light if you can.`, yours: true });
    }
    if (before && mood) items.push({ icon: 'mood', text: `Low mood often shows up before your period (${mood.cyclesElevated} of your last ${mood.cyclesEligible} cycles) — plan something easy and kind for yourself.`, yours: true });
    items.push({ icon: 'leaf', text: 'Sleep, water and warm meals help; gentle movement like walking or stretching eases cramps for many people.' });
    if (during) items.push({ icon: 'alert', text: 'Soaking through a pad or tampon every hour or two, passing large clots, or bleeding more than 7 days is worth getting checked.' });

    if (during) return { kind: 'period', key: `prep:period:${p.lastStart}`, title: `Period day ${cycleDay}`, when: 'Today', inDays: 0, items };
    return {
      kind: 'period',
      key: `prep:period:${p.nextStart}`,
      title: p.lateByDays ? 'Your period could start any day' : inDays <= 1 ? 'Your period is likely very soon' : `Your period is likely in about ${inDays} days`,
      when: p.lateByDays ? 'Any day' : fmtRange(p.rangeStart!, p.rangeEnd!),
      inDays: Math.max(0, inDays),
      items,
    };
  }

  function eggCard(x: PrepInput): PrepCard | null {
    if (p.hideFertility || !p.eggRelease) return null;
    const n = diffDays(today, p.eggRelease);
    if (n > 3 || n < -1) return null;
    const hist = eggDiscomfortHistory(p, x.days);
    const from = addDays(p.eggRelease, -1), to = addDays(p.eggRelease, 1);
    const items: PrepItem[] = [
      hist.hits
        ? { icon: 'twinge', text: `${fmtRange(from, to)} may feel uncomfortable — you logged discomfort around egg release in ${hist.hits} of your last ${hist.of} cycles.`, yours: true }
        : { icon: 'twinge', text: `${fmtRange(from, to)} may bring a twinge on one side, mild bloating or tender breasts — common around egg release. Log it if you feel it, and Peryo learns your pattern.` },
      { icon: 'heat', text: 'Heat and gentle movement help twinges; they usually pass within a day or two.' },
      { icon: 'drop', text: 'Clear, stretchy discharge is normal now — it’s a sign of your fertile days.' },
      { icon: 'shield', text: 'These are your most fertile days. Peryo’s dates are estimates, not contraception — use protection if you don’t want to get pregnant.' },
      { icon: 'alert', text: 'Sudden, strong pain on one side is different from a twinge — log it as “Sudden, on one side” and get checked the same day.' },
    ];
    const title = n > 1 ? `Egg release likely in about ${n} days` : n === 1 ? 'Egg release likely tomorrow' : n === 0 ? 'Egg release likely today' : 'Egg likely travelling today';
    return { kind: 'egg', key: `prep:egg:${p.eggRelease}`, title, when: fmtRange(from, to), inDays: Math.max(0, n - 1), items };
  }
}

function hasHeavy(days: Map<ISODate, DayLog>, a: ISODate, b: ISODate): boolean {
  for (let d = a; d <= b; d = addDays(d, 1)) { const x = days.get(d); if (x?.flow === 'heavy' || x?.heavySigns?.length) return true; }
  return false;
}
