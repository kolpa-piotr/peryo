import { diffDays, fmtShort } from '../lib/dates';
import type { Prediction } from '../engine/predict';
import type { DayLog, Dose, PredictionSnapshot } from '../data/types';
import type { Product } from '../data/products';
import type { ISODate } from '../lib/dates';
import { useState } from 'preact/hooks';
import { t } from '../strings';
import { PainRelief } from './PainRelief';
import { IconChevron } from './icons';

export function Insights({ p, snapshots, days, doses, products }: {
  p: Prediction; snapshots: PredictionSnapshot[]; days: Map<ISODate, DayLog>; doses: Dose[]; products: Product[];
}) {
  const [sub, setSub] = useState<'pain' | null>(null);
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

      <button class="tile tile-slate" style={{ minHeight: '96px', flexDirection: 'row', alignItems: 'center' }} onClick={() => setSub('pain')}>
        <span style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span class="tile-title">{t.painRelief.title}</span>
          <span style={{ fontSize: '15px', fontWeight: 600 }}>{t.painRelief.tileSub}</span>
        </span>
        <IconChevron />
      </button>

      <section class="card-soft">
        <h2 class="h2">{t.insights.stats}</h2>
        <div class="list-row"><span>{t.insights.avgCycle}</span><strong>{p.status === 'ok' ? `${Math.round(p.cycleLength)} days` : '–'}</strong></div>
        <div class="list-row"><span>{t.insights.avgPeriod}</span><strong>{p.periodLength} days</strong></div>
        <div class="list-row"><span>{t.insights.cyclesLogged}</span><strong>{usable}</strong></div>
        <div class="list-row" style={{ borderBottom: 0 }}><span>{t.insights.accuracy}</span><strong>{avgErr !== undefined ? t.insights.accuracyVal(avgErr) : '–'}</strong></div>
        {p.lastStart && <p class="disclaimer">Current cycle started {fmtShort(p.lastStart)}.</p>}
      </section>

      <p class="small">{usable < 2 ? t.insights.needMore(2 - usable) : t.insights.aiSoon}</p>
    </main>
  );
}
