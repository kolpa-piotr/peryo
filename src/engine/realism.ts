/**
 * Realistic synthetic histories for the "does it nag?" tests — healthy people with ordinary variation:
 * cycles 25–33 days that wobble ±2, periods of 4–6 days, typical cramps on days 1–2, sometimes a day where pain
 * changed plans, common premenstrual low mood / tender breasts, normal discharge mid-cycle, and missed check-ins.
 * Only used by tests.
 */
import { addDays, type ISODate } from '../lib/dates';
import type { DayLog, Dose } from '../data/types';

/** Small deterministic PRNG so every run sees the same people. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export interface Person { days: Map<ISODate, DayLog>; doses: Dose[]; today: ISODate; usual: number }

export function healthyPerson(seed: number, cycles = 8, start: ISODate = '2026-01-05'): Person {
  const r = rng(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const usual = 25 + Math.floor(r() * 9); // 25–33
  const checkInRate = 0.4 + r() * 0.55; // how diligent she is
  const pms = r() < 0.6; // most people notice something premenstrually
  const crampy = r() < 0.7;
  const days = new Map<ISODate, DayLog>();
  const doses: Dose[] = [];
  let s = start;
  for (let c = 0; c < cycles; c++) {
    const len = usual + Math.round((r() - 0.5) * 4); // ±2
    const per = 4 + Math.floor(r() * 3); // 4–6
    for (let k = 0; k < len; k++) {
      const date = addDays(s, k);
      const d: DayLog = { date };
      const bleeding = k < per;
      if (bleeding) d.flow = k === 0 ? pick(['medium', 'heavy']) : k >= per - 1 ? 'light' : 'medium';
      const checks = r() < checkInRate;
      if (checks) {
        d.checkInDone = true;
        if (bleeding && k < 2 && crampy) { d.cramps = 2 + Math.floor(r() * 6); if (r() < 0.12) d.impact = true; }
        else d.cramps = r() < 0.1 ? 1 + Math.floor(r() * 2) : 0;
        if (bleeding && d.cramps && d.cramps >= 4) { d.reliefTried = [pick(['heat', 'rest', 'painkiller'])]; d.reliefHelped = pick(['yes', 'yes', 'partly']); }
        const pre = len - k <= 5;
        d.mood = { low: pms && pre ? 2 + Math.floor(r() * 3) : 1 + Math.floor(r() * 2), irritability: pms && pre ? 2 + Math.floor(r() * 3) : 1, anxiety: 1 + Math.floor(r() * 2), swings: 1 };
        d.breasts = pms && pre && r() < 0.6 ? 'tender' : 'none';
        d.skin = pre && r() < 0.3 ? 'acne' : 'clear';
        if (!bleeding) d.discharge = Math.abs(k - (len - 14)) <= 2 ? pick(['watery', 'egg_white']) : pick(['dry', 'sticky', 'creamy']);
        if (r() < 0.03) d.otherPain = ['headache'];
      }
      if (d.flow || d.checkInDone) days.set(date, d);
      if (bleeding && k < 2 && crampy && r() < 0.35) doses.push({ id: `d${c}-${k}`, productId: 'dolormin_frauen', time: 0, date, count: k === 0 ? 2 : 1, helped: 'yes' });
    }
    s = addDays(s, len);
  }
  // today: somewhere in the following cycle
  const today = addDays(s, Math.floor(r() * (usual - 3)));
  const cur = days.get(s) ?? { date: s };
  days.set(s, { ...cur, flow: 'medium' });
  return { days, doses, today, usual };
}
