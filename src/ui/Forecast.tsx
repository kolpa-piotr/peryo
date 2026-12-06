/** Forecast presets — all computed in code (engine/forecast.ts). */
import { fmtRange, fmtShort, type ISODate } from '../lib/dates';
import type { Prediction } from '../engine/predict';
import { forecastCycles, likely, planner, type OutlookDay, type OutlookSymptom } from '../engine/forecast';
import type { Insight, TipBody } from '../data/types';
import { t } from '../strings';
import { AiLabel } from './Ai';

const PHASE_FILL: Record<string, string> = { period: 'var(--pink)', egg: 'var(--slate)', before: 'var(--blue-soft)', after: 'var(--line)' };

export function NextPeriods({ p, today, showPhases }: { p: Prediction; today: ISODate; showPhases: boolean }) {
  const fc = forecastCycles(p, today, 6);
  if (!fc.length) return null;
  return (
    <section class="card">
      <h2 class="h2">{t.forecast.nextPeriods}</h2>
      <div>
        {fc.map((f) => (
          <div class="list-row fc-row" key={f.k} style={{ opacity: f.confidence === 'low' && f.k > 2 ? 0.8 : 1 }}>
            <span style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <strong>{fmtRange(f.rangeStart, f.rangeEnd)}</strong>
              <span class="sub">
                {t.forecast.mostLikely} {fmtShort(f.start)}
                {showPhases && f.fertileStart && f.fertileEnd ? ` · ${t.forecast.fertile} ${fmtRange(f.fertileStart, f.fertileEnd)}` : ''}
              </span>
            </span>
            <span class={`conf conf-${f.confidence}`}>{t.forecast.conf[f.confidence]}</span>
          </div>
        ))}
      </div>
      <p class="disclaimer">{t.forecast.farNote}</p>
    </section>
  );
}

/** Heat strip: rows = symptoms that show up in the next 30 days, columns = days, darkness = how often. */
export function SymptomChart({ o, showPhases }: { o: OutlookDay[]; showPhases: boolean }) {
  const enough = o.filter((d) => d.coverage >= 2).length >= 7;
  const rows = (Object.keys(t.forecast.symptoms) as OutlookSymptom[])
    .map((s) => ({ s, max: Math.max(0, ...o.map((d) => d.chances.find((c) => c.symptom === s)?.p ?? 0)) }))
    .filter((r) => r.max >= 0.4)
    .sort((a, b) => b.max - a.max)
    .slice(0, 5);
  const W = 340, labelW = 96, cell = (W - labelW) / o.length, rowH = 26, top = showPhases ? 22 : 4;
  const H = top + rows.length * rowH + 22;
  return (
    <section class="card">
      <h2 class="h2">{t.forecast.chartTitle}</h2>
      {!enough || !rows.length ? <p class="small">{t.forecast.chartNeed}</p> : (
        <>
          <svg class="chart" viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
            aria-label={`${t.forecast.chartTitle}: ${rows.map((r) => t.forecast.symptoms[r.s]).join(', ')}`}>
            {showPhases && (
              <g>
                <text x="0" y="14">{t.forecast.phaseRow}</text>
                {o.map((d, i) => d.phase && <rect key={d.date} x={labelW + i * cell} y="6" width={cell - 1} height="10" rx="2" fill={PHASE_FILL[d.phase]} />)}
              </g>
            )}
            {rows.map((r, ri) => (
              <g key={r.s}>
                <text x="0" y={top + ri * rowH + 17}>{t.forecast.symptoms[r.s]}</text>
                {o.map((d, i) => {
                  const c = d.chances.find((x) => x.symptom === r.s);
                  const v = d.coverage >= 2 ? c?.p ?? 0 : 0;
                  return <rect key={d.date} x={labelW + i * cell} y={top + ri * rowH + 4} width={cell - 1} height={rowH - 8} rx="3"
                    fill={d.coverage >= 2 ? 'var(--berry)' : 'var(--line)'} fill-opacity={d.coverage >= 2 ? Math.max(0.06, v) : 0.5}>
                    <title>{`${fmtShort(d.date)} · ${t.forecast.symptoms[r.s]}: ${c ? t.forecast.of(c.hits, c.of) : '–'}`}</title>
                  </rect>;
                })}
              </g>
            ))}
            {o.map((d, i) => (i % 7 === 0 && i <= o.length - 5) && (
              <text key={d.date} x={labelW + i * cell} y={H - 4}>{i === 0 ? t.forecast.todayL : fmtShort(d.date)}</text>
            ))}
          </svg>
          <p class="small">{t.forecast.chartSub}</p>
        </>
      )}
    </section>
  );
}

export function Planner({ o, today }: { o: OutlookDay[]; today: ISODate }) {
  const plan = planner(o).filter((r) => r.kind === 'easier' || r.kind === 'light');
  const words = (xs: OutlookSymptom[]) => xs.slice(0, 3).map((s) => t.forecast.symptomsLower[s]).join(', ');
  return (
    <section class="card">
      <h2 class="h2">{t.forecast.plannerTitle}</h2>
      {!plan.length ? <p class="small">{t.forecast.chartNeed}</p> : (
        <>
          <div class="plan">
            {plan.slice(0, 6).map((r) => (
              <div key={r.from} class={`plan-row plan-${r.kind}`}>
                <i aria-hidden="true" />
                <span>
                  <strong>{t.forecast.kinds[r.kind]}</strong>
                  <span class="sub">{r.from === r.to ? (r.from === today ? t.forecast.todayL : fmtShort(r.from)) : fmtRange(r.from, r.to)}
                    {r.why.length ? ` · ${t.forecast.mainly(words(r.why))}` : ''}</span>
                </span>
              </div>
            ))}
          </div>
          <p class="small">{t.forecast.plannerSub}</p>
        </>
      )}
    </section>
  );
}

/** Today screen: what today and tomorrow usually bring, plus the week's tip. */
export function OutlookCard({ o, tip, tipFallback }: { o: OutlookDay[]; tip?: Insight; tipFallback?: TipBody }) {
  const rows = o.slice(0, 2);
  const anyData = rows.some((d) => d.coverage >= 2);
  const body = (tip?.body as TipBody | undefined) ?? tipFallback;
  return (
    <section class="card">
      <h2 class="h2">{t.forecast.outlookTitle}</h2>
      {!anyData ? <p class="small">{t.forecast.needData}</p>
        : rows.every((d) => !likely(d).length) ? <p class="small">{t.forecast.nothingBoth}</p>
        : rows.map((d, i) => {
        const lk = likely(d);
        return (
          <div key={d.date} class="outlook-row">
            <strong>{i === 0 ? t.forecast.todayL : t.forecast.tomorrowL}</strong>
            {lk.length ? (
              <span class="chips">{lk.map((c) => <span key={c.symptom} class="ochip">{t.forecast.symptoms[c.symptom]} <em>{t.forecast.of(c.hits, c.of)}</em></span>)}</span>
            ) : <span class="sub">{t.forecast.nothing}</span>}
          </div>
        );
      })}
      {body && (
        <div class="card-soft">
          <span class="lbl-small">{t.ai.weekTip}</span>
          <p style={{ fontSize: '16px', fontWeight: 600, lineHeight: 1.4 }}>{body.text}</p>
          {tip?.source === 'ai' && <AiLabel when={tip.createdAt} />}
        </div>
      )}
    </section>
  );
}

