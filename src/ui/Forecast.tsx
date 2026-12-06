/**
 * Visual forecasts — all computed in code (engine/forecast.ts), shown instantly.
 * Used on Today (14-day strip), Calendar (dots + day sheet) and Insights (timeline + 30-day chart).
 */
import { EggMark } from './logIcons';
import { SheetTop } from './controls';
import { useEffect } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { addDays, diffDays, fmtDay, fmtRange, fmtShort, type ISODate } from '../lib/dates';
import type { Prediction } from '../engine/predict';
import { classify, forecastCycles, type DayKind, type OutlookDay, type OutlookSymptom } from '../engine/forecast';
import { t } from '../strings';

/* ── tiny symptom icons, grouped so a chip never shows more than three ── */
export type Group = 'pain' | 'mood' | 'flow' | 'body';
export const GROUP_OF: Record<OutlookSymptom, Group> = {
  cramps: 'pain', lower_back: 'pain', headache: 'pain', legs: 'pain',
  mood_low: 'mood', irritability: 'mood', anxiety: 'mood',
  heavy: 'flow', breasts: 'body', acne: 'body',
};
export function GroupIcon({ g, size = 14 }: { g: Group; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 16 16', 'aria-hidden': true as const, class: `gi gi-${g}` };
  if (g === 'pain') return <svg {...common}><path d="M9.5 1 3 9h4.5L6 15l7-8.5H8.5z" fill="currentColor" /></svg>;
  if (g === 'mood') return <svg {...common}><path d="M4.5 12.5a3.5 3.5 0 0 1-.4-7 4.5 4.5 0 0 1 8.6 1.2 2.9 2.9 0 0 1-.4 5.8z" fill="currentColor" /></svg>;
  if (g === 'flow') return <svg {...common}><path d="M8 1.5S3.5 7 3.5 10a4.5 4.5 0 0 0 9 0C12.5 7 8 1.5 8 1.5z" fill="currentColor" /></svg>;
  return <svg {...common}><circle cx="8" cy="8" r="4.5" fill="currentColor" /></svg>;
}
function groupsOf(d: OutlookDay, min = 0.5): Group[] {
  const gs: Group[] = [];
  for (const c of d.chances) if (c.p >= min && c.hits >= 2 && !gs.includes(GROUP_OF[c.symptom])) gs.push(GROUP_OF[c.symptom]);
  return gs.slice(0, 3);
}
export const kindOf = (d: OutlookDay): DayKind => classify(d).kind;
const weekday2 = (d: ISODate) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short' }).slice(0, 2);

/* ── Today: the next 14 days, swipeable ── */
export function WeekStrip({ o, onPick, tip }: { o: OutlookDay[]; onPick: (d: OutlookDay) => void; tip?: ComponentChildren }) {
  const days = o.slice(0, 14);
  const anyGroups = days.some((d) => groupsOf(d).length);
  return (
    <section class="card strip-card" aria-label={t.forecast.stripTitle}>
      <div class="strip-head">
        <h2 class="h2">{t.forecast.stripTitle}</h2>
        {anyGroups && (
          <span class="strip-legend" aria-hidden="true">
            <span><GroupIcon g="pain" size={12} />{t.forecast.groups.pain}</span>
            <span><GroupIcon g="mood" size={12} />{t.forecast.groups.mood}</span>
            <span><GroupIcon g="flow" size={12} />{t.forecast.groups.flow}</span>
          </span>
        )}
      </div>
      <div class="strip">
        {days.map((d, i) => {
          const k = kindOf(d);
          const gs = groupsOf(d);
          const label = [i === 0 ? t.forecast.todayL : fmtDay(d.date),
            d.isPeriod ? t.forecast.periodLikely : d.egg ? t.forecast.eggLikely : d.wander ? t.forecast.eggWander : d.fertile ? t.forecast.fertileEst : '',
            k === 'light' || k === 'easier' ? t.forecast.kinds[k] : '', d.twinge ? t.forecast.twingeShort : '', ...gs.map((g) => t.forecast.groups[g])].filter(Boolean).join(', ');
          return (
            <button key={d.date} aria-label={label} onClick={() => onPick(d)}
              class={`sd${i === 0 ? ' now' : ''}${d.isPeriod ? ' per' : d.fertile || d.wander ? ' fer' : ''}${d.egg ? ' egg' : ''}${d.wander ? ' wander' : ''}`}>
              {(d.egg || d.wander) && <span class="sd-egg"><EggMark wander={d.wander} size={14} /></span>}
              <span class="sd-wd">{i === 0 ? t.forecast.todayShort : weekday2(d.date)}</span>
              <span class="sd-n">{Number(d.date.slice(8))}</span>
              <span class="sd-ic">{gs.map((g) => <GroupIcon key={g} g={g} size={13} />)}{d.twinge && !gs.includes('pain') && <Twinge />}</span>
              <i class={`sd-k k-${k}`} />
            </button>
          );
        })}
      </div>
      <div class="strip-key" aria-hidden="true">
        <span><i class="sw per" />{t.forecast.keyPeriod}</span>
        <span><i class="sw fer" />{t.forecast.keyFertile}</span>
        <span><i class="bar k-easier" />{t.forecast.kinds.easier}</span>
        <span><i class="bar k-light" />{t.forecast.kinds.light}</span>
      </div>
      {tip}
    </section>
  );
}

/* ── Tap a future day (Today strip or Calendar): what it usually brings ── */
export function ForecastDaySheet({ date, o, p, today, onClose }: { date: ISODate; o?: OutlookDay; p: Prediction; today: ISODate; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  let isPeriod = o?.isPeriod ?? false, fertile = o?.fertile ?? false, egg = o?.egg ?? false, wander = o?.wander ?? false;
  if (!o) {
    // Beyond the outlook horizon: period / fertile days from the cycle forecast alone
    for (const f of forecastCycles(p, today, 12)) {
      if (date >= f.start && date <= f.periodEnd) isPeriod = true;
      if (f.fertileStart && f.fertileEnd && date >= f.fertileStart && date <= f.fertileEnd) fertile = true;
      if (f.eggRelease === date) egg = true;
      if (f.eggRelease && addDays(f.eggRelease, 1) === date) wander = true;
    }
  }
  const k = o ? kindOf(o) : 'unknown';
  const bars = (o?.chances ?? []).filter((c) => c.p >= 0.2).slice(0, 5);
  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={fmtDay(date)}>
        <SheetTop onBack={onClose} />
        <span class="lbl-small">{t.forecast.forecastFor}</span>
        <h2 class="title" style={{ fontSize: '32px' }}>{fmtDay(date)}</h2>
        <div class="chips">
          {isPeriod && <span class="tagc per">{t.forecast.periodLikely}</span>}
          {egg && <span class="tagc egg"><EggMark size={14} />{t.forecast.eggLikely}</span>}
          {wander && !egg && <span class="tagc egg"><EggMark wander size={14} />{t.forecast.eggWander}</span>}
          {(egg || wander) && <p class="small">{t.forecast.eggExplain}</p>}
          {o?.twinge && <p class="twinge-line"><Twinge size={16} />{t.forecast.twinge[o.twinge]}</p>}
          {!egg && !wander && fertile && <span class="tagc fer">{t.forecast.fertileEst}</span>}
          {o && <span class="tagc">{t.forecast.cycleDay(o.cycleDay)}</span>}
          {(k === 'light' || k === 'easier') && <span class={`tagc k-${k}`}>{t.forecast.kinds[k]}</span>}
        </div>
        {o && o.coverage >= 2 ? (
          bars.length ? (
            <div class="fbars">
              {bars.map((c) => (
                <div key={c.symptom} class="bar-row">
                  <span class="bar-l"><GroupIcon g={GROUP_OF[c.symptom]} size={14} />{t.forecast.symptoms[c.symptom]}</span>
                  <span class="bar-t"><i style={{ width: `${Math.round(c.p * 100)}%` }} /></span>
                  <span class="bar-v">{t.forecast.of(c.hits, c.of)}</span>
                </div>
              ))}
            </div>
          ) : <p class="small">{t.forecast.nothing}</p>
        ) : <p class="small">{o ? t.forecast.needData : t.forecast.tooFar}</p>}
        <p class="disclaimer">{t.forecast.notPromise}</p>
        <button class="pill pill-primary" style={{ alignSelf: 'flex-start' }} onClick={onClose}>{t.log.done}</button>
      </div>
    </div>
  );
}

/* ── Insights: periods on a ~6-month timeline ── */
const firstOfNextMonth = (d: ISODate) => addDays(d.slice(0, 8) + '01', 32).slice(0, 8) + '01';

export function PeriodTimeline({ p, today, showPhases }: { p: Prediction; today: ISODate; showPhases: boolean }) {
  const fc = forecastCycles(p, today, 6);
  if (!fc.length) return null;
  const end = addDays(fc[fc.length - 1].rangeEnd, 4);
  const total = Math.max(1, diffDays(today, end));
  const W = 340;
  const x = (d: ISODate) => Math.max(0, Math.min(W, (diffDays(today, d) / total) * W));
  const months: ISODate[] = [];
  for (let m = firstOfNextMonth(today); m < end; m = firstOfNextMonth(m)) months.push(m);
  const next = fc[0];
  return (
    <section class="card">
      <h2 class="h2">{t.forecast.nextPeriods}</h2>
      <div class="next-big">
        <strong>{fmtRange(next.rangeStart, next.rangeEnd)}</strong>
        <span>{t.forecast.mostLikely} {fmtShort(next.start)} · {t.forecast.inDays(Math.max(0, diffDays(today, next.start)))}</span>
      </div>
      <svg class="chart" viewBox={`0 0 ${W} 74`} width="100%" role="img" aria-label={fc.map((f) => fmtRange(f.rangeStart, f.rangeEnd)).join('; ')}>
        {months.map((m) => (
          <g key={m}>
            <line x1={x(m)} x2={x(m)} y1="6" y2="56" stroke="var(--line)" stroke-width="1" />
            <text x={x(m) + 3} y="70">{new Date(m + 'T12:00:00').toLocaleDateString('en-GB', { month: 'short' })}</text>
          </g>
        ))}
        <line x1="0" x2={W} y1="26" y2="26" stroke="var(--line-2)" stroke-width="1" />
        {fc.map((f) => (
          <g key={f.k} opacity={f.k === 1 ? 1 : f.k === 2 ? 0.8 : 0.6}>
            {showPhases && f.fertileStart && f.fertileEnd && (
              <rect x={x(f.fertileStart)} y="42" width={Math.max(3, x(f.fertileEnd) - x(f.fertileStart))} height="8" rx="4" fill="var(--slate)" />
            )}
            <rect x={x(f.rangeStart)} y="16" width={Math.max(8, x(f.rangeEnd) - x(f.rangeStart))} height="20" rx="10" fill="var(--pink)" />
            <circle cx={x(f.start)} cy="26" r="4" fill="var(--ink)" />
          </g>
        ))}
        <line x1="1" x2="1" y1="6" y2="56" stroke="var(--ink)" stroke-width="2" />
      </svg>
      <div class="strip-key" aria-hidden="true">
        <span><i class="sw per" />{t.forecast.keyRange}</span>
        <span><i class="dotk" />{t.forecast.mostLikely}</span>
        {showPhases && <span><i class="sw" style={{ background: 'var(--slate)' }} />{t.forecast.keyFertile}</span>}
      </div>
      <p class="disclaimer">{t.forecast.farNote}</p>
    </section>
  );
}

/* ── Insights: 30-day symptom chart with an easier/tougher row ── */
const PHASE_FILL: Record<string, string> = { period: 'var(--pink)', egg: 'var(--slate)', before: 'var(--blue-soft)', after: 'var(--line)' };

export function SymptomChart({ o, showPhases }: { o: OutlookDay[]; showPhases: boolean }) {
  const days = o.slice(0, 30);
  const enough = days.filter((d) => d.coverage >= 2).length >= 7;
  const rows = (Object.keys(t.forecast.symptoms) as OutlookSymptom[])
    .map((s) => ({ s, max: Math.max(0, ...days.map((d) => d.chances.find((c) => c.symptom === s)?.p ?? 0)) }))
    .filter((r) => r.max >= 0.4).sort((a, b) => b.max - a.max).slice(0, 4);
  const W = 340, labelW = 92, cell = (W - labelW) / days.length, rowH = 22;
  const top = (showPhases ? 18 : 0) + 18;
  const H = top + rows.length * rowH + 20;
  return (
    <section class="card">
      <h2 class="h2">{t.forecast.chartTitle}</h2>
      {!enough || !rows.length ? <p class="small">{t.forecast.chartNeed}</p> : (
        <>
          <svg class="chart" viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
            aria-label={`${t.forecast.chartTitle}: ${rows.map((r) => t.forecast.symptoms[r.s]).join(', ')}`}>
            {showPhases && (
              <g>
                <text x="0" y="12">{t.forecast.phaseRow}</text>
                {days.map((d, i) => d.phase && <rect key={d.date} x={labelW + i * cell} y="4" width={cell - 1} height="9" rx="2" fill={PHASE_FILL[d.phase]} />)}
              </g>
            )}
            <g>
              <text x="0" y={top - 6}>{t.forecast.dayRow}</text>
              {days.map((d, i) => {
                const k = kindOf(d);
                const on = k === 'light' || k === 'easier';
                return <rect key={d.date} x={labelW + i * cell} y={top - 14} width={cell - 1} height="9" rx="2"
                  fill={k === 'light' ? 'var(--berry)' : k === 'easier' ? 'var(--forest)' : 'var(--line)'} fill-opacity={on ? 1 : 0.4} />;
              })}
            </g>
            {rows.map((r, ri) => (
              <g key={r.s}>
                <text x="0" y={top + ri * rowH + 15}>{t.forecast.symptoms[r.s]}</text>
                {days.map((d, i) => {
                  const c = d.chances.find((x) => x.symptom === r.s);
                  const v = d.coverage >= 2 ? c?.p ?? 0 : 0;
                  return <rect key={d.date} x={labelW + i * cell} y={top + ri * rowH + 4} width={cell - 1} height={rowH - 7} rx="3"
                    fill={d.coverage >= 2 ? 'var(--berry)' : 'var(--line)'} fill-opacity={d.coverage >= 2 ? Math.max(0.07, v) : 0.5} />;
                })}
              </g>
            ))}
            {days.map((d, i) => (i % 7 === 0 && i <= days.length - 5) && (
              <text key={d.date} x={labelW + i * cell} y={H - 3}>{i === 0 ? t.forecast.todayL : fmtShort(d.date)}</text>
            ))}
          </svg>
          <div class="strip-key" aria-hidden="true">
            <span><i class="bar k-easier" />{t.forecast.kinds.easier}</span>
            <span><i class="bar k-light" />{t.forecast.kinds.light}</span>
            <span><i class="sw" style={{ background: 'var(--berry)' }} />{t.forecast.darker}</span>
          </div>
        </>
      )}
    </section>
  );
}

/** Small zigzag for days that may bring an egg-release twinge. */
export function Twinge({ size = 13 }: { size?: number }) {
  return (
    <svg class="twinge" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="#7f97b8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M1.5 9l3-4 3 6 3-7 3.5 5" />
    </svg>
  );
}
