/**
 * Health notes — deterministic rules from claude/knowledge-base-rule-set.md. Code decides; the wording is
 * fixed, human-written copy in src/strings.ts (t.health[id]) and is never generated or reworded by AI.
 *
 * Levels: info (education) · check (see a doctor or gynaecologist, not urgent) · urgent (same day / 112).
 * Most rules need repetition across cycles (to avoid alert fatigue); single-event triggers are only those the
 * guidelines treat that way: bleeding after sex, breast lump / nipple / skin changes, and the urgent combinations.
 * Notes never name a diagnosis and never call anything "abnormal".
 */
import { addDays, diffDays, type ISODate } from '../lib/dates';
import type { DayLog, Dose, Profile, SexLog } from '../data/types';
import type { Cycle, Period, Prediction } from './predict';
import { findPatterns } from './patterns';

export type Level = 'info' | 'check' | 'urgent';

export type NoteId =
  | 'cycle_short' | 'cycle_long' | 'cycle_spread' | 'no_period' | 'long_bleed_once' | 'long_bleed'
  | 'heavy' | 'heavy_repeat' | 'between_periods' | 'between_45' | 'after_sex' | 'urgent_late_bleed_pain'
  | 'pain_outside' | 'pain_bowel_urination' | 'pain_sex_once' | 'pain_sex' | 'relief_not_helping' | 'pain_impact' | 'pain_impact_info'
  | 'urgent_one_sided' | 'shoulder_tip'
  | 'discharge_fishy_grey' | 'discharge_curdy' | 'discharge_curdy_repeat' | 'discharge_green' | 'discharge_with_pain'
  | 'urgent_discharge_fever' | 'discharge_recurrent'
  | 'breast_change' | 'breast_hot_red' | 'urgent_breast_fever' | 'breast_one_side' | 'breast_premenstrual'
  | 'mood_premenstrual' | 'mood_premenstrual_info' | 'mood_all_cycle' | 'cycles_more_variable';

export interface HealthNote {
  id: NoteId;
  level: Level;
  /** newest date behind the note — a dismissal is tied to it, so new evidence brings the note back */
  evidence: ISODate;
  /** numbers for the fixed copy */
  n?: number;
  of?: number;
  items?: string[];
}

export interface HealthInput {
  days: Map<ISODate, DayLog>;
  sex: SexLog[];
  doses: Dose[];
  profile: Profile;
  pred: Prediction;
  today: ISODate;
}

const isBleed = (d?: DayLog) => d?.flow === 'light' || d?.flow === 'medium' || d?.flow === 'heavy';
const isSpotOrBleed = (d?: DayLog) => d?.flow === 'spotting' || isBleed(d);
const hasUnusual = (d?: DayLog) => !!d?.dischargeUnusual?.length;
const pelvicPain = (d?: DayLog) => (d?.cramps ?? 0) >= 4 || !!d?.otherPain?.includes('one_sided_sudden');
const max = (a: ISODate, b: ISODate) => (a > b ? a : b);
const MOOD_KEYS = ['low', 'irritability', 'anxiety', 'swings'] as const;

function within(date: ISODate, today: ISODate, n: number): boolean {
  const k = diffDays(date, today);
  return k >= 0 && k < n;
}

/** The logged (non-seeded) period containing a date, ±`pad` days. */
function inPeriod(periods: Period[], date: ISODate, pad = 0): boolean {
  return periods.some((p) => !p.seeded && date >= addDays(p.start, -pad) && date <= addDays(p.end, pad));
}

/** Start of the cycle that contains `date` (last period start on or before it). */
function cycleStartOf(periods: Period[], date: ISODate): ISODate | undefined {
  let s: ISODate | undefined;
  for (const p of periods) if (p.start <= date) s = p.start;
  return s;
}

/** Group dates by the cycle they fall in. */
function cyclesWith(periods: Period[], dates: ISODate[]): Set<ISODate> {
  const out = new Set<ISODate>();
  for (const d of dates) { const s = cycleStartOf(periods, d); if (s) out.add(s); }
  return out;
}

function newest(dates: ISODate[]): ISODate {
  return dates.reduce((a, b) => max(a, b));
}

export function healthNotes(input: HealthInput): HealthNote[] {
  const { days, sex, doses, profile, pred, today } = input;
  const notes: HealthNote[] = [];
  const add = (n: HealthNote) => notes.push(n);
  const all = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  const recent = (n: number) => all.filter((d) => within(d.date, today, n));
  const periods = pred.periods.filter((p) => !p.seeded);
  const age = profile.age;
  const stage = profile.lifeStage;
  const cyclePaused = stage === 'pregnant' || stage === 'postpartum';
  const onHC = stage === 'hormonal_contraception';
  const valid: Cycle[] = pred.cycles.filter((c) => !c.missedLogSuspect);
  const last3 = valid.slice(-3);
  const yearAgo = addDays(today, -365);
  const sixMonthsAgo = addDays(today, -183);

  /* ── Bleeding and cycle pattern ─────────────────────────────── */
  if (!cyclePaused && !onHC && last3.length >= 2) {
    const short = last3.filter((c) => c.length < 24);
    const veryShort = last3.filter((c) => c.length < 21);
    if (short.length >= 2 || veryShort.length >= 1) {
      add({ id: 'cycle_short', level: 'check', evidence: addDays(newest(short.concat(veryShort).map((c) => c.start)), 1), n: short.length || veryShort.length, of: last3.length });
    }
    const long = last3.filter((c) => c.length > 38);
    if (long.length >= 2) add({ id: 'cycle_long', level: 'check', evidence: addDays(newest(long.map((c) => c.start)), 1), n: long.length, of: last3.length });
  }
  if (!cyclePaused && !onHC && valid.length >= 6) {
    const lens = valid.slice(-12).map((c) => c.length);
    const spread = Math.max(...lens) - Math.min(...lens);
    if (spread > 9) add({ id: 'cycle_spread', level: 'info', evidence: valid[valid.length - 1].start, n: spread });
  }
  // Perimenopause education (age ≥40): ≥2 adjacent differences of ≥7 days within 12 months [S STRAW]
  if (!cyclePaused && age && age >= 40) {
    const yr = valid.filter((c) => c.start >= yearAgo);
    let jumps = 0;
    for (let i = 1; i < yr.length; i++) if (Math.abs(yr[i].length - yr[i - 1].length) >= 7) jumps++;
    if (jumps >= 2) add({ id: 'cycles_more_variable', level: 'info', evidence: yr[yr.length - 1].start });
  }
  // No period for a long time [S NHS / STRAW]
  if (!cyclePaused && !onHC && pred.lastStart && periods.length) {
    const gap = diffDays(pred.lastStart, today);
    if (gap >= 90) add({ id: 'no_period', level: 'check', evidence: addDays(pred.lastStart, 90), n: gap });
    else if (gap >= 60) add({ id: 'no_period', level: age !== undefined && age >= 40 ? 'info' : 'check', evidence: addDays(pred.lastStart, 60), n: gap });
  }
  // Long bleeds [S FIGO >8 days; NHS]
  const longBleeds = periods.filter((p) => p.length > 8 && p.start >= sixMonthsAgo);
  if (longBleeds.length >= 2 || longBleeds.some((p) => p.length >= 10)) {
    add({ id: 'long_bleed', level: 'check', evidence: newest(longBleeds.map((p) => p.end)), n: Math.max(...longBleeds.map((p) => p.length)) });
  } else if (longBleeds.length === 1) {
    add({ id: 'long_bleed_once', level: 'info', evidence: longBleeds[0].end, n: longBleeds[0].length });
  }
  // Heavy bleeding that affected the day [S NHS signs + NICE "interferes with quality of life"]
  const heavyCycles = new Map<ISODate, ISODate>();
  for (const p of periods) {
    const pd: DayLog[] = [];
    for (let d = p.start; d <= p.end; d = addDays(d, 1)) { const x = days.get(d); if (x) pd.push(x); }
    const signs = pd.some((x) => x.heavySigns?.length) || pd.filter((x) => x.flow === 'heavy').length >= 3;
    const impact = pd.some((x) => x.impact);
    if (signs && impact) heavyCycles.set(p.start, p.end);
  }
  if (heavyCycles.size >= 2) add({ id: 'heavy_repeat', level: 'check', evidence: newest([...heavyCycles.values()]), n: heavyCycles.size });
  else if (heavyCycles.size === 1) add({ id: 'heavy', level: 'check', evidence: [...heavyCycles.values()][0] });

  // Bleeding or spotting between periods [S NHS]; on hormonal contraception: persisting >3 months
  const between = all.filter((d) => isSpotOrBleed(d) && !inPeriod(periods, d.date, 2) && periods.length > 0 && d.date > periods[0].start);
  if (between.length) {
    if (age !== undefined && age >= 45) add({ id: 'between_45', level: 'check', evidence: newest(between.map((d) => d.date)) });
    else {
      const cyc = cyclesWith(periods, between.map((d) => d.date));
      const months = new Set(between.map((d) => d.date.slice(0, 7)));
      if ((!onHC && cyc.size >= 2) || (onHC && months.size >= 3)) {
        add({ id: 'between_periods', level: 'check', evidence: newest(between.map((d) => d.date)), n: onHC ? months.size : cyc.size });
      }
    }
  }
  // Bleeding after sex — even once [S NHS]
  const afterSex = sex.filter((s) => s.bleedingAfter);
  if (afterSex.length) add({ id: 'after_sex', level: 'check', evidence: newest(afterSex.map((s) => s.date)) });

  // URGENT: late period + unusual bleeding + tummy pain [S NHS]
  if (pred.lateByDays && pred.lateByDays > 0) {
    const r = recent(3);
    const bleed = r.filter((d) => isSpotOrBleed(d));
    const pain = r.filter((d) => pelvicPain(d) || (d.cramps ?? 0) >= 3);
    if (bleed.length && pain.length) add({ id: 'urgent_late_bleed_pain', level: 'urgent', evidence: newest([...bleed, ...pain].map((d) => d.date)) });
  }

  /* ── Pain ───────────────────────────────────────────────────── */
  // Pain ≥2 days before the period or on non-period days, in ≥2 cycles [S features, I count]
  if (!cyclePaused && valid.length >= 2) {
    const painDays = all.filter((d) => {
      if ((d.cramps ?? 0) < 3) return false;
      if (inPeriod(periods, d.date, 0)) return false;
      // the day right before a period (day −1) is normal for period pain
      return !periods.some((p) => addDays(p.start, -1) === d.date);
    });
    const cyc = cyclesWith(periods, painDays.map((d) => d.date));
    if (cyc.size >= 2) add({ id: 'pain_outside', level: 'check', evidence: newest(painDays.map((d) => d.date)), n: cyc.size });
  }
  // Pain with bowel movements or on urination [S ESHRE] — on ≥2 days
  const bu = all.filter((d) => d.otherPain?.includes('bowel') || d.otherPain?.includes('urination'));
  if (bu.length >= 2) {
    const items = [...new Set(bu.flatMap((d) => (d.otherPain ?? []).filter((x) => x === 'bowel' || x === 'urination')))];
    add({ id: 'pain_bowel_urination', level: 'check', evidence: newest(bu.map((d) => d.date)), n: bu.length, items });
  }
  // Pain during sex
  const sexPain = sex.filter((s) => s.painDuring);
  if (sexPain.length >= 2) add({ id: 'pain_sex', level: 'check', evidence: newest(sexPain.map((s) => s.date)), n: sexPain.length });
  else if (sexPain.length === 1) add({ id: 'pain_sex_once', level: 'info', evidence: sexPain[0].date });

  // Painkillers / relief not helping in ≥3 consecutive cycles [S AAFP principle, I count]
  {
    const notHelped = (start: ISODate, end: ISODate) => {
      const ds = doses.filter((x) => x.date >= start && x.date < end && x.helped === 'no');
      const rel = all.filter((d) => d.date >= start && d.date < end && d.reliefTried?.includes('painkiller') && d.reliefHelped === 'no');
      return ds.length + rel.length > 0;
    };
    let run = 0, best = 0, ev: ISODate | undefined;
    const cs = valid.map((c) => [c.start, addDays(c.start, c.length)] as const);
    if (pred.lastStart) cs.push([pred.lastStart, addDays(today, 1)] as const);
    for (const [s, e] of cs) {
      if (notHelped(s, e)) { run++; if (run >= best) { best = run; ev = s; } } else run = 0;
    }
    if (best >= 3 && ev) add({ id: 'relief_not_helping', level: 'check', evidence: ev, n: best });
  }
  // Pain that changes plans [S ESHRE absenteeism; ACOG: dysmenorrhoea that disrupts life despite treatment].
  // A day off now and then is ordinary period pain → info. "See a doctor" only when it keeps happening
  // (≥3 of the last 6 cycles) AND it is severe (≥7/10) or treatment didn't help, in ≥2 of those cycles.
  {
    const since = valid.length >= 6 ? valid[valid.length - 6].start : (valid[0]?.start ?? '0000-01-01');
    const imp = all.filter((d) => d.date >= since && d.impact && ((d.cramps ?? 0) >= 3 || d.otherPain?.length || d.dayShape === 'cut_short' || d.dayShape === 'stayed_in'));
    const cyc = cyclesWith(periods, imp.map((d) => d.date));
    const severe = imp.filter((d) => (d.cramps ?? 0) >= 7 || d.reliefHelped === 'no' || doses.some((x) => x.date === d.date && x.helped === 'no'));
    const severeCyc = cyclesWith(periods, severe.map((d) => d.date));
    if (cyc.size >= 3 && severeCyc.size >= 2) add({ id: 'pain_impact', level: 'check', evidence: newest(imp.map((d) => d.date)), n: cyc.size });
    else if (cyc.size >= 2) add({ id: 'pain_impact_info', level: 'info', evidence: newest(imp.map((d) => d.date)), n: cyc.size });
  }
  // URGENT: sudden pain on one side (today or the last 2 days)
  {
    const r = recent(3).filter((d) => d.otherPain?.includes('one_sided_sudden'));
    if (r.length) add({ id: 'urgent_one_sided', level: 'urgent', evidence: newest(r.map((d) => d.date)) });
  }
  // Shoulder-tip pain around the period in ≥2 cycles [S ESHRE]
  {
    const st = all.filter((d) => d.otherPain?.includes('shoulder_tip') && inPeriod(periods, d.date, 3));
    const cyc = cyclesWith(periods, st.map((d) => d.date));
    if (cyc.size >= 2) add({ id: 'shoulder_tip', level: 'check', evidence: newest(st.map((d) => d.date)), n: cyc.size });
  }

  /* ── Discharge [S NHS / RCGP] ───────────────────────────────── */
  const persisting = (pred2: (d: DayLog) => boolean) => {
    const r = all.filter((d) => pred2(d) && within(d.date, today, 60));
    // ≥2 days within 14 days of each other
    for (let i = 1; i < r.length; i++) if (diffDays(r[i - 1].date, r[i].date) <= 14) return r;
    return [] as DayLog[];
  };
  {
    const fg = persisting((d) => !!d.dischargeUnusual?.some((x) => x === 'fishy' || x === 'grey'));
    if (fg.length) add({ id: 'discharge_fishy_grey', level: 'check', evidence: newest(fg.map((d) => d.date)), n: fg.length });
    const gr = persisting((d) => !!d.dischargeUnusual?.some((x) => x === 'green_yellow' || x === 'frothy'));
    if (gr.length) add({ id: 'discharge_green', level: 'check', evidence: newest(gr.map((d) => d.date)), n: gr.length });
    const curdy = all.filter((d) => d.dischargeUnusual?.includes('white_curdy') && d.dischargeUnusual?.includes('itch'));
    const curdyCycles = cyclesWith(periods, curdy.map((d) => d.date));
    if (curdyCycles.size >= 2) add({ id: 'discharge_curdy_repeat', level: 'check', evidence: newest(curdy.map((d) => d.date)), n: curdyCycles.size });
    else if (curdy.some((d) => within(d.date, today, 30))) add({ id: 'discharge_curdy', level: 'info', evidence: newest(curdy.map((d) => d.date)) });
    // Unusual discharge with pelvic pain, or with bleeding between periods (within a week)
    const withPain = all.filter((d) => hasUnusual(d) && within(d.date, today, 30) && all.some((x) =>
      Math.abs(diffDays(d.date, x.date)) <= 7 && ((pelvicPain(x) && !inPeriod(periods, x.date)) || (isSpotOrBleed(x) && !inPeriod(periods, x.date, 2)))));
    if (withPain.length) add({ id: 'discharge_with_pain', level: 'check', evidence: newest(withPain.map((d) => d.date)) });
    // URGENT: unusual discharge + fever + pelvic pain within 3 days
    const r = recent(3);
    if (r.some(hasUnusual) && r.some((d) => d.fever) && r.some(pelvicPain)) {
      add({ id: 'urgent_discharge_fever', level: 'urgent', evidence: newest(r.map((d) => d.date)) });
    }
    // Recurrent: unusual discharge in ≥4 cycles in 12 months [I; BASHH ≥4/year U]
    const un = all.filter((d) => hasUnusual(d) && d.date >= yearAgo);
    const unCycles = cyclesWith(periods, un.map((d) => d.date));
    if (unCycles.size >= 4) add({ id: 'discharge_recurrent', level: 'check', evidence: newest(un.map((d) => d.date)), n: unCycles.size });
  }

  /* ── Breasts [S NHS / NICE NG12] ────────────────────────────── */
  {
    const ch = all.filter((d) => d.breastChanges?.some((x) => x === 'lump' || x === 'nipple' || x === 'dimpling'));
    if (ch.length) {
      const items = [...new Set(ch.flatMap((d) => (d.breastChanges ?? []).filter((x) => x !== 'hot_red')))];
      add({ id: 'breast_change', level: 'check', evidence: newest(ch.map((d) => d.date)), items });
    }
    const hot = all.filter((d) => d.breastChanges?.includes('hot_red'));
    const r = recent(3);
    if (r.some((d) => d.breastChanges?.includes('hot_red')) && r.some((d) => d.fever)) {
      add({ id: 'urgent_breast_fever', level: 'urgent', evidence: newest(r.map((d) => d.date)) });
    } else if (hot.length) {
      add({ id: 'breast_hot_red', level: 'check', evidence: newest(hot.map((d) => d.date)) });
    }
    // One-sided tenderness on ≥3 days in each of ≥2 cycles [I]
    const one = all.filter((d) => (d.breasts === 'tender' || d.breasts === 'swollen') && (d.breastSide === 'left' || d.breastSide === 'right'));
    const per = new Map<ISODate, number>();
    for (const d of one) { const s = cycleStartOf(periods, d.date); if (s) per.set(s, (per.get(s) ?? 0) + 1); }
    const cyc = [...per.values()].filter((v) => v >= 3).length;
    if (cyc >= 2) add({ id: 'breast_one_side', level: 'check', evidence: newest(one.map((d) => d.date)), n: cyc });
  }

  /* ── Mood and patterns [S C-PASS, RCOG] ─────────────────────── */
  if (!cyclePaused) {
    const pr = findPatterns(pred.cycles, days);
    const lastCycleEnd = valid.length ? addDays(valid[valid.length - 1].start, valid[valid.length - 1].length) : today;
    const moods = pr.all.filter((p) => p.status === 'consistent' && p.symptom.startsWith('mood_'));
    if (moods.length) {
      // A premenstrual dip is common. "Worth talking to a doctor" only when it is marked (≥5/6 on ≥2 days) or
      // it affected her day, in ≥2 recent cycles — C-PASS/DSM-5 need impairment, not just a pattern.
      let marked = 0;
      for (const c of valid.slice(-6)) {
        const pre: DayLog[] = [];
        for (let k = Math.max(0, c.length - 7); k < c.length; k++) { const d = days.get(addDays(c.start, k)); if (d) pre.push(d); }
        const strong = pre.filter((d) => MOOD_KEYS.some((m) => (d.mood?.[m] ?? 0) >= 5)).length;
        if (strong >= 2 || pre.some((d) => d.impact && !isBleed(d))) marked++;
      }
      const base = { evidence: lastCycleEnd, n: Math.max(...moods.map((m) => m.cyclesElevated)), of: pr.eligibleCycles, items: moods.map((m) => m.symptom.slice(5)) };
      add(marked >= 2 ? { id: 'mood_premenstrual', level: 'check', ...base } : { id: 'mood_premenstrual_info', level: 'info', ...base });
    }
    const br = pr.all.find((p) => p.symptom === 'breasts' && p.status === 'consistent');
    if (br) add({ id: 'breast_premenstrual', level: 'info', evidence: lastCycleEnd, n: br.cyclesElevated, of: pr.eligibleCycles });

    // Low mood or anxiety all cycle long, no symptom-free week, in ≥2 cycles
    let allCycle = 0;
    for (const c of valid.slice(-6)) {
      const ds: DayLog[] = [];
      for (let k = 0; k < c.length; k++) { const d = days.get(addDays(c.start, k)); if (d?.mood) ds.push(d); }
      if (ds.length < 10) continue;
      const highShare = ds.filter((d) => (d.mood!.low ?? 0) >= 4 || (d.mood!.anxiety ?? 0) >= 4).length / ds.length;
      const ref = ds.filter((d) => { const k = diffDays(c.start, d.date); return k >= 3 && k <= 9; });
      const refHigh = ref.filter((d) => (d.mood!.low ?? 0) >= 4 || (d.mood!.anxiety ?? 0) >= 4).length;
      if (highShare >= 0.6 && ref.length >= 3 && refHigh / ref.length >= 0.5) allCycle++;
    }
    if (allCycle >= 2) add({ id: 'mood_all_cycle', level: 'check', evidence: lastCycleEnd, n: allCycle });
  }

  // Order: urgent, check, info; newest evidence first
  const rank: Record<Level, number> = { urgent: 0, check: 1, info: 2 };
  return notes.sort((a, b) => rank[a.level] - rank[b.level] || b.evidence.localeCompare(a.evidence));
}

/* ── Crisis scan (M4) ────────────────────────────────────────────────────────
 * Runs on the phone only. A flagged note shows the fixed crisis screen at once and is never sent to AI.
 * English, German and Polish phrases. Deliberately broad: a false positive shows a kind screen; a miss is worse.
 */
const CRISIS = [
  // English
  'suicid', 'kill myself', 'killing myself', 'end my life', 'end it all', 'want to die', 'wanna die', 'wish i was dead',
  'wish i were dead', 'better off dead', 'self harm', 'self-harm', 'selfharm', 'hurt myself', 'cut myself', 'cutting myself',
  'no reason to live', 'not want to live', "don't want to live", 'dont want to live', 'take my life', 'overdose',
  // German
  'suizid', 'selbstmord', 'umbringen', 'nicht mehr leben', 'sterben will', 'will sterben', 'mich ritzen', 'ritze mich',
  'mir etwas antun', 'mir was antun', 'mein leben beenden', 'keinen sinn mehr',
  // Polish
  'samobój', 'samoboj', 'zabić się', 'zabic sie', 'zabije się', 'zabiję się', 'nie chcę żyć', 'nie chce zyc', 'nie chcę już żyć',
  'skończyć ze sobą', 'skonczyc ze soba', 'okaleczam', 'tnę się', 'tne sie', 'chcę umrzeć', 'chce umrzec',
];

export function crisisFlag(text: string | undefined): boolean {
  if (!text) return false;
  const s = text.toLowerCase().replace(/[’']/g, "'");
  return CRISIS.some((k) => s.includes(k));
}
