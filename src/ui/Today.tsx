import { diffDays, fmtDay, fmtRange, fmtShort, today as todayISO } from '../lib/dates';
import type { Prediction } from '../engine/predict';
import type { DayLog, Settings } from '../data/types';
import type { PainkillerFacts } from '../engine/painkillers';
import { SafetyCards, clock } from './Painkillers';
import type { HealthNote } from '../engine/health';
import { HealthNoteCard } from './Safety';
import { t } from '../strings';
import { IconEgg } from './icons';
import type { ComponentChildren } from 'preact';

interface Props {
  p: Prediction;
  day: DayLog | undefined;
  track: Settings['track'];
  onOpenCalendar: () => void;
  onLogDate: (date: string) => void;
  onMissedNo: (cycleStart: string) => void;
  onCheckIn: () => void;
  pkFacts: PainkillerFacts;
  onPainkillers: () => void;
  note?: HealthNote;
  onOpenNote: (n: HealthNote) => void;
  /** Today & tomorrow outlook (phase 6) */
  outlook?: ComponentChildren;
  /** "How sure is this?" strip under the next-period card */
  certainty?: ComponentChildren;
}

export function Today({ p, day, track, onOpenCalendar, onLogDate, onMissedNo, onCheckIn, pkFacts, onPainkillers, note, onOpenNote, outlook, certainty }: Props) {
  // One prompt at a time: a "worth checking" note beats the missed-log question, which beats an info note
  const showNote = note && (note.level === 'check' || !p.missedLogQuestion);
  const showPhases = track.phases;
  const now = todayISO();
  const longDate = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <main class="screen" aria-label={t.tabs.today}>
      <div class="topline"><p class="date-label">{longDate}</p></div>

      {/* Painkiller safety displays come first: fixed copy, never AI */}
      {track.painkillers && <SafetyCards safety={pkFacts.safety.filter((x) => x.level !== 'info')} />}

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
          {showNote && <HealthNoteCard note={note!} onOpen={() => onOpenNote(note!)} />}
          {!showNote && p.missedLogQuestion && (
            <div class="prompt" role="region" aria-label="Question">
              <p style={{ fontSize: '18px', fontWeight: 800 }}>{t.today.missedQ(fmtShort(p.missedLogQuestion))}</p>
              <p class="small">{t.today.missedSub}</p>
              <div class="row">
                <button class="pill pill-primary" onClick={() => onLogDate(p.missedLogQuestion!)}>{t.today.missedYes}</button>
                {p.missedLogCycleStart && <button class="pill" onClick={() => onMissedNo(p.missedLogCycleStart!)}>{t.today.missedNo}</button>}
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
              {p.eggRelease && <EggCard egg={p.eggRelease} sd={Math.min(3, Math.round(p.eggReleaseSd))} now={now}
                label={p.fertileLabel ?? 'estimate'} fromTest={!!p.eggFromTest} />}
            </section>
          )}

          <button class="card-pink" onClick={onOpenCalendar} aria-label={`${t.today.nextLikely} ${fmtRange(p.rangeStart!, p.rangeEnd!)}, ${t.certainty.level[p.lateByDays ? 'low' : p.confidence]}. Open calendar.`}>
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
          </button>
          {certainty}
        </>
      )}

      {p.status === 'ok' && outlook}

      {(track.checkIn || track.painkillers) && (
        <div class="grid2">
          {track.checkIn && (
            <button class="tile tile-forest" onClick={onCheckIn}>
              <span class="tile-title">{day?.checkInDone ? t.today.checkedIn : t.today.checkIn}</span>
              <span class="chip" style={{ alignSelf: 'flex-start', background: day?.checkInDone ? 'var(--white)' : 'var(--pink)', color: 'var(--ink)', fontSize: '16px', padding: '8px 16px' }}>
                {day?.checkInDone ? t.today.edit : t.today.checkInBtn}
              </span>
            </button>
          )}
          {track.painkillers && (
            <button class="tile tile-slate" onClick={onPainkillers}>
              <span style={{ fontSize: '16px', fontWeight: 700 }}>{t.today.painkillers}</span>
              <span style={{ fontFamily: 'var(--display)', fontWeight: 800, fontSize: '40px', lineHeight: 0.9 }}>
                {pkFacts.countToday}{' '}
                <span style={{ fontFamily: 'var(--text)', fontSize: '16px', fontWeight: 700 }}>
                  {t.pk.todayCount(pkFacts.countToday, pkFacts.lastToday ? clock(pkFacts.lastToday.time) : undefined)}
                </span>
              </span>
            </button>
          )}
        </div>
      )}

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

function EggCard({ egg, sd, now, label, fromTest }: { egg: string; sd: number; now: string; label: 'estimate' | 'likely' | 'likely_soon'; fromTest: boolean }) {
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
        <p class="small">
          {fromTest
            ? `${fmtDay(egg)} · ${t.today.fertileLabel[label]}, ${t.today.eggFromTest}`
            : label === 'likely'
              ? `${fmtDay(egg)} · ${t.today.fertileLabel.likely}, ±${Math.max(2, sd)} days`
              : t.today.eggSub(fmtDay(egg), Math.max(2, sd))}
        </p>
      </div>
    </div>
  );
}

