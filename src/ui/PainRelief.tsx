import type { DayLog, Dose } from '../data/types';
import type { Product } from '../data/products';
import type { Prediction } from '../engine/predict';
import { crampsByPeriodDay, whatHelped } from '../engine/painRelief';
import type { ISODate } from '../lib/dates';
import { t } from '../strings';
import { IconChevron } from './icons';

export function PainRelief({ p, days, doses, products, onBack }: {
  p: Prediction; days: Map<ISODate, DayLog>; doses: Dose[]; products: Product[]; onBack: () => void;
}) {
  const cramps = crampsByPeriodDay(p.periods, days);
  const helped = whatHelped(days.values(), doses, products, t.checkin.reliefTried);

  const W = 340, H = 150, base = H - 6;
  const bw = 30;
  const gap = cramps.byDay.length ? (W - 20) / 7 : 0;

  return (
    <main class="screen" aria-label={t.painRelief.title}>
      <button class="backlink" onClick={onBack}><IconChevron left />{t.painRelief.back}</button>
      <h1 class="title">{t.painRelief.title}</h1>

      <section class="card">
        <h2 class="h2">{t.painRelief.crampsByDay}</h2>
        {cramps.byDay.length === 0 ? (
          <p class="small">{t.painRelief.noCramps}</p>
        ) : (
          <>
            <svg class="chart" viewBox={`0 0 ${W} ${H + 24}`} width="100%" role="img"
              aria-label={`Average cramps: ${cramps.byDay.map((d) => `day ${d.day} ${d.avg}`).join(', ')} out of 10`}>
              <line x1="10" x2={W} y1={base} y2={base} stroke="var(--line)" stroke-width="1" />
              {cramps.byDay.map((d) => {
                const h = Math.max(4, (d.avg / 10) * (H - 30));
                const x = 10 + (d.day - 1) * gap + (gap - bw) / 2;
                return (
                  <g key={d.day}>
                    <rect x={x} y={base - h} width={bw} height={h} rx="8" fill="var(--pink)" />
                    <text x={x + bw / 2} y={base - h - 6} text-anchor="middle" style={{ fill: 'var(--fg)' }}>{d.avg}</text>
                    <text x={x + bw / 2} y={H + 16} text-anchor="middle">{t.painRelief.day(d.day)}</text>
                  </g>
                );
              })}
            </svg>
            <p class="small">{t.painRelief.crampsSub(cramps.periodsUsed)}</p>
          </>
        )}
      </section>

      <section class="card">
        <h2 class="h2">{t.painRelief.helped}</h2>
        {helped.length === 0 ? (
          <p class="small">{t.painRelief.noHelped}</p>
        ) : (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }} role="list">
              {helped.map((b) => (
                <div key={b.key} role="listitem" aria-label={`${b.label}: helped ${Math.round(b.score * 100)}% of ${b.times} times`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '16px', fontWeight: 700 }}>
                    <span>{b.label}</span><span style={{ color: 'var(--muted)' }}>{t.painRelief.times(b.times)}</span>
                  </div>
                  <div style={{ height: '14px', borderRadius: '7px', background: 'var(--line)', marginTop: '4px' }} aria-hidden="true">
                    <div style={{ width: `${Math.max(3, b.score * 100)}%`, height: '100%', borderRadius: '7px', background: 'var(--slate)' }} />
                  </div>
                </div>
              ))}
            </div>
            <p class="small">{t.painRelief.helpedSub}</p>
          </>
        )}
      </section>

      <div class="card-soft"><p class="small">{t.painRelief.tip}</p></div>
      <p class="disclaimer">{t.pk.standing}</p>
    </main>
  );
}
