import { diffDays, fmtShort } from '../lib/dates';
import type { Prediction } from '../engine/predict';
import type { DayLog, Dose, PredictionSnapshot, SexLog } from '../data/types';
import type { HealthNote } from '../engine/health';
import { findPatterns, phaseRates, type ChartSymptom, type PhaseKey } from '../engine/patterns';
import { HealthNoteCard } from './Safety';
import type { Product } from '../data/products';
import type { ISODate } from '../lib/dates';
import { useState } from 'preact/hooks';
import { Fragment, type ComponentChildren } from 'preact';
import { t } from '../strings';
import { PainRelief } from './PainRelief';
import { IconChevron } from './icons';

export function Insights({ p, snapshots, days, doses, products, sex, notes, onOpenNote, ahead }: {
  p: Prediction; snapshots: PredictionSnapshot[]; days: Map<ISODate, DayLog>; doses: Dose[]; products: Product[];
  sex: SexLog[]; notes: HealthNote[]; onOpenNote: (n: HealthNote) => void;
  /** phase 6: the "Ahead" tab (brief + forecasts) */
  ahead?: ComponentChildren;
}) {
  const [sub, setSub] = useState<'pain' | null>(null);
  const [tab, setTab] = useState<'ahead' | 'body' | 'history'>(ahead ? 'ahead' : 'body');
  if (sub === 'pain') return <PainRelief p={p} days={days} doses={doses} products={products} onBack={() => setSub(null)} />;
  const cycles = p.cycles.slice(-12);
  const usable = cycles.filter((c) => !c.missedLogSuspect).length;

  // Accuracy: for each saved prediction whose cycle has ended, compare "most likely" with the real start
  const errors: number[] = [];
  for (const s of snapshots) {
    const actual = p.periods.find((x) => x.start > s.fromStart && !x.seeded);
    if (actual) errors.push(Math.abs(diffDays(s.mostLikely, actual.start)));
  }
  const avgErr = errors.length ? Math.round((errors.reduce((a, b) => a + b, 0) / errors.length) * 10) / 10 : undefined;

  const W = 340, H = 170, pad = 26;
  const max = Math.max(40, ...cycles.map((c) => c.length));
  const bw = cycles.length ? Math.min(28, (W - pad) / cycles.length - 6) : 0;

  return (
    <main class="screen" aria-label={t.insights.title}>
      <h1 class="title" style={{ marginTop: '8px' }}>{t.insights.title}</h1>

      <div class="itabs" role="tablist" aria-label={t.insights.title}>
        {ahead && <button role="tab" aria-selected={tab === 'ahead'} onClick={() => setTab('ahead')}>{t.insights.tabs.ahead}</button>}
        <button role="tab" aria-selected={tab === 'body'} onClick={() => setTab('body')}>{t.insights.tabs.body}</button>
        <button role="tab" aria-selected={tab === 'history'} onClick={() => setTab('history')}>{t.insights.tabs.history}</button>
      </div>

      {tab === 'ahead' && ahead}

      {tab === 'body' && (
        <>
      <Patterns p={p} days={days} />
      <PhaseChart p={p} days={days} sex={sex} />

      <section class="card">
        <h2 class="h2">{t.health.sectionTitle}</h2>
        {notes.length === 0
          ? <p class="small">{t.health.none}</p>
          : notes.map((n) => <HealthNoteCard key={n.id} note={n} onOpen={() => onOpenNote(n)} />)}
      </section>

      <button class="tile tile-slate" style={{ minHeight: '96px', flexDirection: 'row', alignItems: 'center' }} onClick={() => setSub('pain')}>
        <span style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span class="tile-title">{t.painRelief.title}</span>
          <span style={{ fontSize: '15px', fontWeight: 600 }}>{t.painRelief.tileSub}</span>
        </span>
        <IconChevron />
      </button>

        </>
      )}

      {tab === 'history' && (
        <>
      <section class="card">
        <h2 class="h2">{t.insights.cycleLengths}</h2>
        {cycles.length === 0 ? (
          <p class="small">{t.insights.needMore(2 - Math.min(2, usable))}</p>
        ) : (
          <>
            <svg class="chart" viewBox={`0 0 ${W} ${H + 22}`} width="100%" role="img"
              aria-label={`Cycle lengths: ${cycles.map((c) => c.length).join(', ')} days`}>
              {[21, 28, 35].map((y) => {
                const yy = H - (y / max) * (H - 10);
                return <g key={y}><line x1={pad} x2={W} y1={yy} y2={yy} stroke="var(--line)" stroke-width="1" /><text x="0" y={yy + 4}>{y}</text></g>;
              })}
              {cycles.map((c, i) => {
                const h = (c.length / max) * (H - 10);
                const x = pad + 6 + i * ((W - pad) / cycles.length);
                return (
                  <g key={c.start}>
                    <rect x={x} y={H - h} width={bw} height={h} rx={Math.min(8, bw / 2)}
                      fill={c.missedLogSuspect ? 'transparent' : 'var(--pink)'}
                      stroke={c.missedLogSuspect ? 'var(--deep-pink)' : 'none'}
                      stroke-dasharray={c.missedLogSuspect ? '4 3' : undefined} stroke-width="2" />
                    <text x={x + bw / 2} y={H + 16} text-anchor="middle">{c.length}</text>
                  </g>
                );
              })}
            </svg>
            <p class="small">{t.insights.cycleLengthsSub}</p>
          </>
        )}
      </section>

      <section class="card-soft">
        <h2 class="h2">{t.insights.stats}</h2>
        <div class="list-row"><span>{t.insights.avgCycle}</span><strong>{p.status === 'ok' ? `${Math.round(p.cycleLength)} days` : '–'}</strong></div>
        <div class="list-row"><span>{t.insights.avgPeriod}</span><strong>{p.periodLength} days</strong></div>
        <div class="list-row"><span>{t.insights.cyclesLogged}</span><strong>{usable}</strong></div>
        <div class="list-row" style={{ borderBottom: 0 }}><span>{t.insights.accuracy}</span><strong>{avgErr !== undefined ? t.insights.accuracyVal(avgErr) : '–'}</strong></div>
        {p.lastStart && <p class="disclaimer">Current cycle started {fmtShort(p.lastStart)}.</p>}
      </section>

          {usable < 2 && <p class="small">{t.insights.needMore(2 - usable)}</p>}
        </>
      )}
    </main>
  );
}

function Patterns({ p, days }: { p: Prediction; days: Map<ISODate, DayLog> }) {
  const r = findPatterns(p.cycles, days);
  return (
    <section class="card">
      <h2 class="h2">{t.patterns.title}</h2>
      {r.needMore > 0 ? <p class="small">{t.patterns.needMore(r.needMore)}</p>
        : r.patterns.length === 0 ? <p class="small">{t.patterns.none}</p>
        : r.patterns.map((x) => (
          <div key={x.symptom} class="card-soft" style={{ gap: '4px' }}>
            <p style={{ fontSize: '16px', fontWeight: 700 }}>
              {x.status === 'consistent'
                ? t.patterns.consistent(t.patterns.names[x.symptom], x.cyclesElevated, x.cyclesEligible)
                : t.patterns.emerging(t.patterns.names[x.symptom])}
            </p>
          </div>
        ))}
    </section>
  );
}

function PhaseChart({ p, days, sex }: { p: Prediction; days: Map<ISODate, DayLog>; sex: SexLog[] }) {
  const { rates, cyclesUsed } = phaseRates(p.cycles, days, sex);
  const rows: ChartSymptom[] = ['cramps', 'lower_back', 'mood_low', 'breasts', 'desire'];
  const cols: PhaseKey[] = ['period', 'before', 'egg', 'after'];
  const shown = rows.filter((r) => Object.keys(rates[r]).length > 0);
  return (
    <section class="card">
      <h2 class="h2">{t.patterns.chartTitle}</h2>
      {cyclesUsed === 0 || !shown.length ? <p class="small">{t.patterns.chartNeed}</p> : (
        <>
          <div class="dotgrid" role="table" aria-label={t.patterns.chartTitle}>
            <span />
            {t.patterns.chartCols.map((c) => <span key={c} class="h" role="columnheader">{c}</span>)}
            {shown.map((r) => (
              <Fragment key={r}>
                <span class="r" role="rowheader">{t.patterns.chartRows[r]}</span>
                {cols.map((c) => {
                  const v = rates[r][c] ?? 0;
                  const size = v > 0 ? 8 + Math.round(v * 22) : 4;
                  return (
                    <span key={r + c} class="c" role="cell" aria-label={`${t.patterns.chartRows[r]}, ${c}: ${Math.round(v * 100)}%`}>
                      <i style={{ width: `${size}px`, height: `${size}px`, opacity: v > 0 ? 1 : 0.25 }} />
                    </span>
                  );
                })}
              </Fragment>
            ))}
          </div>
          <p class="small">{t.patterns.chartSub}</p>
        </>
      )}
    </section>
  );
}
