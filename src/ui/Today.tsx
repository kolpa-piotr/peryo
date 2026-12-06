import { diffDays, fmtDay, fmtRange, fmtShort, today as todayISO } from '../lib/dates';
import type { Prediction } from '../engine/predict';
import { t } from '../strings';
import { IconEgg } from './icons';

interface Props {
  p: Prediction;
  onOpenCalendar: () => void;
  onLogDate: (date: string) => void;
  showPhases: boolean;
}

export function Today({ p, onOpenCalendar, onLogDate, showPhases }: Props) {
  const now = todayISO();
  const longDate = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <main class="screen" aria-label={t.tabs.today}>
      <div class="topline"><p class="date-label">{longDate}</p></div>

      {p.status === 'paused' && (
        <div class="card-soft"><p class="small">{t.today.paused[p.pausedReason!]}</p></div>
      )}

      {p.status === 'no_data' && (
        <div class="card">
          <h1 class="title">{t.today.noData}</h1>
          <p class="small">{t.today.noDataSub}</p>
        </div>
      )}

      {p.status === 'ok' && (
        <>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px' }}>
            <h1 class="hero">Day {p.cycleDay}</h1>
            <p class="hero-sub">{t.today.dayOf(Math.round(p.cycleLength))}</p>
          </div>

          {/* One prompt card at a time, only when needed */}
          {p.missedLogQuestion && (
            <div class="prompt" role="region" aria-label="Question">
              <p style={{ fontSize: '18px', fontWeight: 800 }}>{t.today.missedQ(fmtShort(p.missedLogQuestion))}</p>
              <p class="small">{t.today.missedSub}</p>
              <div class="row">
                <button class="pill pill-primary" onClick={() => onLogDate(p.missedLogQuestion!)}>{t.today.missedYes}</button>
              </div>
            </div>
          )}

          {p.hideFertility && <div class="card-soft"><p class="small">{t.today.contraception}</p></div>}
          {p.mayBeIrregular && <div class="card-soft"><p class="small">{t.today.irregular}</p></div>}

          {showPhases && p.phase && p.phaseDays && (
            <section class="card" aria-label="Cycle phase">
              <div>
                <p class="label">{t.today.mostLikely}</p>
                <p class="title" style={{ marginTop: '2px' }}>{t.phaseTitle[p.phase]}</p>
              </div>
              <PhaseBar p={p} />
              {p.eggRelease && <EggCard egg={p.eggRelease} sd={Math.min(3, Math.round(p.eggReleaseSd))} now={now} />}
            </section>
          )}

          <button class="card-pink" onClick={onOpenCalendar} aria-label={`${t.today.nextLikely} ${fmtRange(p.rangeStart!, p.rangeEnd!)}, ${t.confidence[p.confidence]} confidence. Open calendar.`}>
            <div>
              {p.lateByDays ? (
                <>
                  <p style={{ fontSize: '16px', fontWeight: 700 }}>{t.today.nextLikely}</p>
                  <p class="big" style={{ marginTop: '2px' }}>{t.today.late(p.lateByDays)}</p>
                  <p style={{ marginTop: '4px', fontSize: '15px', fontWeight: 600 }}>{t.today.lateSub}</p>
                </>
              ) : (
                <>
                  <p style={{ fontSize: '16px', fontWeight: 700 }}>{t.today.nextLikely}</p>
                  <p class="big" style={{ marginTop: '2px' }}>{fmtRange(p.rangeStart!, p.rangeEnd!)}</p>
                  <p style={{ marginTop: '4px', fontSize: '16px', fontWeight: 600 }}>{t.today.inAbout(diffDays(now, p.nextStart!))}</p>
                </>
              )}
            </div>
            <span class="chip">{t.confidence[p.confidence]}<br />confidence</span>
          </button>
        </>
      )}

      <div class="grid2">
        <div class="tile tile-forest" aria-disabled="true">
          <span class="tile-title">{t.today.checkIn}</span>
          <span class="chip chip-soon" style={{ alignSelf: 'flex-start' }}>{t.today.soon}</span>
        </div>
        <div class="tile tile-slate" aria-disabled="true">
          <span style={{ fontSize: '16px', fontWeight: 700 }}>{t.today.painkillers}</span>
          <span class="chip chip-soon" style={{ alignSelf: 'flex-start' }}>{t.today.soon}</span>
        </div>
      </div>

      <p class="disclaimer">{t.disclaimer}</p>
    </main>
  );
}

function PhaseBar({ p }: { p: Prediction }) {
  const d = p.phaseDays!;
  const parts = [
    { k: 'period' as const, days: d.period, bg: 'var(--pink)' },
    { k: 'before' as const, days: d.before, bg: 'var(--line)' },
    { k: 'egg' as const, days: d.egg, bg: 'var(--slate)' },
    { k: 'after' as const, days: d.after, bg: 'var(--line-2)' },
  ];
  // Where today sits inside its own (most likely) phase segment
  let startDay = 1;
  for (const x of parts) { if (x.k === p.phase) break; startDay += x.days; }
  const cur = parts.find((x) => x.k === p.phase)!;
  const within = Math.min(0.95, Math.max(0.05, (p.cycleDay! - startDay + 0.5) / cur.days));
  const size = (k: string, days: number) => ({ flex: `${days} 1 0`, minWidth: k === 'egg' ? '74px' : '44px' });
  return (
    <div class="phasebar" role="img" aria-label={`Cycle phases, today most likely in the ${t.phase[p.phase!].toLowerCase()} phase`}>
      <div class="bars">
        {parts.map((x) => (
          <span key={x.k} style={{ ...size(x.k, x.days), background: x.bg, position: 'relative' }}>
            {x.k === p.phase && <span class="marker" aria-hidden="true" style={{ left: `${within * 100}%` }} />}
          </span>
        ))}
      </div>
      <div class="names" aria-hidden="true">
        {parts.map((x) => <span key={x.k} style={size(x.k, x.days)} class={x.k === p.phase ? 'on' : ''}>{t.phase[x.k]}</span>)}
      </div>
    </div>
  );
}

function EggCard({ egg, sd, now }: { egg: string; sd: number; now: string }) {
  const n = diffDays(now, egg);
  let head: string;
  if (n === 0) head = t.today.eggToday;
  else if (n === 1) head = t.today.eggTomorrow;
  else if (n > 1) head = t.today.eggIn(n);
  else head = t.today.eggWas;
  // Past by more than a week: not worth a card any more
  if (n < -7) return null;
  return (
    <div class="egg">
      <IconEgg />
      <div>
        <strong>{head}</strong>
        <p class="small">{t.today.eggSub(fmtDay(egg), Math.max(2, sd))}</p>
      </div>
    </div>
  );
}

