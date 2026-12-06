import { useState } from 'preact/hooks';
import { addDays, addMonths, daysInMonth, fmtMonth, startOfMonth, today as todayISO, weekdayMon, WEEKDAY_LABELS, type ISODate } from '../lib/dates';
import type { DayLog, SexLog } from '../data/types';
import type { Prediction } from '../engine/predict';
import { t } from '../strings';
import { IconChevron } from './icons';

interface Props {
  days: Map<ISODate, DayLog>;
  sex: SexLog[];
  p: Prediction;
  showPhases: boolean;
  onPick: (date: ISODate) => void;
}

export function Calendar({ days, sex, p, showPhases, onPick }: Props) {
  const now = todayISO();
  const sexDays = new Set(sex.filter((x) => x.kind !== 'none').map((x) => x.date));
  const [month, setMonth] = useState(startOfMonth(now));

  // Estimates: next period (dashed), fertile days (light blue), egg release (ringed). Only from today on.
  const predicted = new Set<ISODate>();
  const fertile = new Set<ISODate>();
  if (p.status === 'ok' && p.nextStart) {
    const from = p.lateByDays ? addDays(now, 1) : p.nextStart;
    for (let i = 0; i < p.periodLength; i++) {
      const d = addDays(from, i);
      if (d > now) predicted.add(d);
    }
    if (showPhases && p.fertileStart && p.fertileEnd) {
      for (let d = p.fertileStart; d <= p.fertileEnd; d = addDays(d, 1)) if (d >= now) fertile.add(d);
    }
  }
  const egg = showPhases && p.eggRelease && p.eggRelease >= now ? p.eggRelease : undefined;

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
          else if (fertile.has(d)) { cls.push('fertile'); desc.push(t.calendar.legendFertile); }
          if (d === egg) { cls.push('egg'); desc.push(t.calendar.legendEgg); }
          if (log?.checkInDone) desc.push(t.day.checkInDone);
          if (sexDays.has(d)) desc.push(t.day.sexEntry);
          if (d === now) cls.push('today');
          if (d > now) cls.push('future');
          return (
            <button
              key={d}
              class={cls.join(' ')}
              onClick={() => d <= now && onPick(d)}
              aria-disabled={d > now}
              aria-label={`${Number(d.slice(8))} ${fmtMonth(d)}${desc.length ? ', ' + desc.join(', ') : ''}`}
            >
              {Number(d.slice(8))}
              {sexDays.has(d) && <span class="mini" aria-hidden="true" />}
              {log?.checkInDone && <span class="ckd" aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      <div class="legend">
        <span><i class="sw" style={{ background: 'var(--pink)' }} />{t.calendar.legendPeriod}</span>
        <span><i class="sw" style={{ border: '2px dashed var(--deep-pink)' }} />{t.calendar.legendPred}</span>
        {showPhases && <span><i class="sw" style={{ background: 'var(--blue-soft)' }} />{t.calendar.legendFertile}</span>}
        {showPhases && <span><i class="sw" style={{ boxShadow: 'inset 0 0 0 2px var(--slate)' }} />{t.calendar.legendEgg}</span>}
        <span><i class="sw" style={{ width: '8px', height: '8px', background: 'var(--forest)' }} />{t.day.checkInDone}</span>
        {sex.length > 0 && <span><i class="sw" style={{ width: '8px', height: '8px', background: 'var(--deep-pink)' }} />{t.day.sexEntry}</span>}
      </div>
      {month !== startOfMonth(now) && (
        <button class="pill" style={{ alignSelf: 'flex-start' }} onClick={() => setMonth(startOfMonth(now))}>{t.calendar.todayBtn}</button>
      )}
      <p class="disclaimer">{t.disclaimer}</p>
    </main>
  );
}
