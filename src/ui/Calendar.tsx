import { useState } from 'preact/hooks';
import { EggMark } from './logIcons';
import { Twinge } from './Forecast';
import { addDays, addMonths, daysInMonth, fmtMonth, startOfMonth, today as todayISO, weekdayMon, WEEKDAY_LABELS, type ISODate } from '../lib/dates';
import type { DayLog, SexLog } from '../data/types';
import type { Prediction } from '../engine/predict';
import { classify, forecastCycles, type OutlookDay } from '../engine/forecast';
import { t } from '../strings';
import { IconChevron } from './icons';

interface Props {
  days: Map<ISODate, DayLog>;
  sex: SexLog[];
  p: Prediction;
  showPhases: boolean;
  onPick: (date: ISODate) => void;
  /** phase 6: forecast per future day (dots) and a tap opens the forecast sheet */
  outlook?: OutlookDay[];
  onFuture?: (date: ISODate) => void;
}

export function Calendar({ days, sex, p, showPhases, onPick, outlook, onFuture }: Props) {
  const fcKind = new Map((outlook ?? []).map((d) => [d.date, classify(d).kind]));
  const now = todayISO();
  const sexDays = new Set(sex.filter((x) => x.kind !== 'none').map((x) => x.date));
  const [month, setMonth] = useState(startOfMonth(now));

  // Estimates for the next 6 cycles: periods (dashed; later ones fainter), fertile days (light blue), egg release (ringed)
  const predicted = new Set<ISODate>();
  const far = new Set<ISODate>();
  const fertile = new Set<ISODate>();
  const eggs = new Set<ISODate>();
  for (const f of forecastCycles(p, now, 6)) {
    for (let i = 0; i < p.periodLength; i++) {
      const d = addDays(f.start, i);
      if (d > now) (f.k === 1 && !f.open ? predicted : far).add(d);
    }
    if (showPhases && f.fertileStart && f.fertileEnd) {
      for (let d = f.fertileStart; d <= f.fertileEnd; d = addDays(d, 1)) if (d >= now) fertile.add(d);
    }
    if (showPhases && f.eggRelease && addDays(f.eggRelease, 1) >= now) eggs.add(f.eggRelease);
  }
  // This cycle's fertile window / egg release come from the live prediction (tests and discharge can move them)
  if (showPhases && p.fertileStart && p.fertileEnd) {
    for (let d = p.fertileStart; d <= p.fertileEnd; d = addDays(d, 1)) if (d >= now) fertile.add(d);
  }
  if (showPhases && p.eggRelease && addDays(p.eggRelease, 1) >= now) eggs.add(p.eggRelease);
  // the day after release the egg travels down the tube (lives up to about a day)
  const wander = new Set([...eggs].map((e) => addDays(e, 1)).filter((d) => !eggs.has(d)));

  const twinge = new Set((outlook ?? []).filter((o) => o.twinge).map((o) => o.date));
  const lead = weekdayMon(month);
  const n = daysInMonth(month);
  const cells: (ISODate | null)[] = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => addDays(month, i))];

  return (
    <main class="screen" aria-label={t.tabs.calendar}>
      <div class="cal-head">
        <button class="icon-btn" aria-label={t.calendar.prev} onClick={() => setMonth(addMonths(month, -1))}><IconChevron left /></button>
        <h1 class="h2">{fmtMonth(month)}</h1>
        <button class="icon-btn" aria-label={t.calendar.next} onClick={() => setMonth(addMonths(month, 1))}><IconChevron /></button>
      </div>

      <div class="cal" role="grid">
        {WEEKDAY_LABELS.map((w) => <span class="wd" key={w} aria-hidden="true">{w.slice(0, 2)}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={`x${i}`} class="day out" aria-hidden="true" />;
          const log = days.get(d);
          const cls = ['day'];
          const desc: string[] = [];
          if (log?.flow === 'light' || log?.flow === 'medium' || log?.flow === 'heavy') { cls.push('period'); desc.push(`${t.flow[log.flow]} flow`); }
          else if (log?.flow === 'spotting') { cls.push('spot'); desc.push(t.flow.spotting); }
          else if (predicted.has(d)) { cls.push('pred'); desc.push(t.calendar.legendPred); }
          else if (far.has(d)) { cls.push('pred', 'far'); desc.push(t.calendar.legendFar); }
          else if (fertile.has(d)) { cls.push('fertile'); desc.push(t.calendar.legendFertile); }
          if (eggs.has(d) && d >= now) { cls.push('egg'); desc.push(t.calendar.legendEgg); }
          if (wander.has(d) && d >= now) { cls.push('wander'); desc.push(t.calendar.legendWander); }
          if (log?.checkInDone) desc.push(t.day.checkInDone);
          if (sexDays.has(d)) desc.push(t.day.sexEntry);
          if (d === now) cls.push('today');
          if (d > now) cls.push('future');
          const fk = fcKind.get(d);
          if (d > now && fk === 'light') desc.push(t.forecast.kinds.light);
          if (d > now && twinge.has(d)) desc.push(t.forecast.twingeShort);
          if (d > now && onFuture) desc.push(t.calendar.tapForecast);
          return (
            <button
              key={d}
              class={cls.join(' ')}
              onClick={() => (d <= now ? onPick(d) : onFuture?.(d))}
              aria-disabled={d > now && !onFuture}
              aria-label={`${Number(d.slice(8))} ${fmtMonth(d)}${desc.length ? ', ' + desc.join(', ') : ''}`}
            >
              {Number(d.slice(8))}
              {(cls.includes('egg') || cls.includes('wander')) && <EggMark wander={cls.includes('wander')} size={13} />}
              {sexDays.has(d) && <span class="mini" aria-hidden="true" />}
              {log?.checkInDone && <span class="ckd" aria-hidden="true" />}
              {d > now && fcKind.get(d) === 'light' && <span class="fcd k-light" aria-hidden="true" />}
              {d > now && twinge.has(d) && !cls.includes('egg') && !cls.includes('wander') && <span class="cal-tw"><Twinge size={11} /></span>}
            </button>
          );
        })}
      </div>

      <div class="legend">
        <span><i class="sw" style={{ background: 'var(--pink)' }} />{t.calendar.legendPeriod}</span>
        <span><i class="sw" style={{ border: '2px dashed var(--deep-pink)' }} />{t.calendar.legendPred}</span>
        <span><i class="sw" style={{ border: '2px dotted var(--deep-pink)', opacity: 0.6 }} />{t.calendar.legendFar}</span>
        {showPhases && <span><i class="sw" style={{ background: 'var(--blue-soft)' }} />{t.calendar.legendFertile}</span>}
        {showPhases && <span><EggMark size={13} />{t.calendar.legendEgg}</span>}
        {showPhases && <span><EggMark wander size={13} />{t.calendar.legendWander}</span>}
        {showPhases && twinge.size > 0 && <span><Twinge size={13} />{t.forecast.twingeShort}</span>}
        <span><i class="sw" style={{ width: '8px', height: '8px', background: 'var(--forest)' }} />{t.day.checkInDone}</span>
        {outlook?.some((d) => classify(d).kind === 'light') && <span><i class="bar k-light" />{t.forecast.kinds.light}</span>}
        {sex.length > 0 && <span><i class="sw" style={{ width: '8px', height: '8px', background: 'var(--deep-pink)' }} />{t.day.sexEntry}</span>}
      </div>
      {month !== startOfMonth(now) && (
        <button class="pill" style={{ alignSelf: 'flex-start' }} onClick={() => setMonth(startOfMonth(now))}>{t.calendar.todayBtn}</button>
      )}
      <p class="disclaimer">{t.disclaimer}</p>
    </main>
  );
}
