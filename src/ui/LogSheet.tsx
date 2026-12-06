import { useEffect, useRef, useState } from 'preact/hooks';
import { addDays, fmtDay, today as todayISO, type ISODate } from '../lib/dates';
import { FLOWS, type DayLog, type Flow } from '../data/types';
import { t } from '../strings';
import { Drops } from './icons';

interface Props {
  date: ISODate;
  days: Map<ISODate, DayLog>;
  /** open straight on the bleeding question (from the calendar or a prompt) */
  startOnPeriod?: boolean;
  onSetFlow: (date: ISODate, flow: Flow | undefined) => Promise<void>;
  onClose: () => void;
}

/**
 * The + sheet. Two taps for a period: + → Period opens the flow row → tap a flow (saved immediately).
 * Other tiles arrive in phase 2–3.
 */
export function LogSheet({ date: initial, days, startOnPeriod, onSetFlow, onClose }: Props) {
  const now = todayISO();
  const [date, setDate] = useState(initial);
  const [view, setView] = useState<'tiles' | 'period'>(startOnPeriod ? 'period' : 'tiles');
  const [savedMsg, setSavedMsg] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const current = days.get(date)?.flow;

  useEffect(() => {
    sheet.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);

  const pick = async (f: Flow) => {
    await onSetFlow(date, f === current ? undefined : f);
    setSavedMsg(true);
    setTimeout(onClose, 450);
  };

  const yesterday = addDays(now, -1);
  const tiles: [keyof typeof t.log.tiles, string][] = [
    ['period', 'var(--pink)'], ['pain', 'var(--deep-pink)'], ['painkiller', 'var(--slate)'],
    ['sex', 'var(--deep-pink)'], ['checkIn', 'var(--forest)'], ['test', 'var(--slate)'], ['note', 'var(--muted)'],
  ];

  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={t.log.title} tabIndex={-1} ref={sheet}>
        <span class="grabber" aria-hidden="true" />
        <div class="datechips" role="group" aria-label="Date">
          <button class="datechip" aria-pressed={date === now} onClick={() => setDate(now)}>{t.log.dateToday}</button>
          <button class="datechip" aria-pressed={date === yesterday} onClick={() => setDate(yesterday)}>{t.log.dateYesterday}</button>
          <label class="datechip" style={{ display: 'inline-flex', alignItems: 'center' }} aria-pressed={date !== now && date !== yesterday}>
            <span class="sr-only" style={{ position: 'absolute', left: '-9999px' }}>{t.log.pickDate}</span>
            <input type="date" max={now} value={date} onInput={(e) => { const v = (e.target as HTMLInputElement).value; if (v && v <= now) setDate(v); }} />
          </label>
        </div>

        {view === 'tiles' ? (
          <>
            <h2 class="h2">{fmtDay(date)}</h2>
            <div class="tiles">
              {tiles.map(([k, color]) => (
                <button key={k} class="logtile" disabled={k !== 'period'} onClick={() => k === 'period' && setView('period')}>
                  <span class="dot" style={{ background: k === 'period' ? color : 'var(--line)' }} aria-hidden="true" />
                  <span>{t.log.tiles[k]}{k !== 'period' && <><br /><small style={{ fontWeight: 600 }}>{t.today.soon}</small></>}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <h2 class="h2">{t.log.flowQ} · {fmtDay(date)}</h2>
            <div class="flows" role="group" aria-label={t.log.flowQ}>
              {FLOWS.map((f, i) => (
                <button key={f} class="flow" aria-pressed={current === f} onClick={() => pick(f)}>
                  <Drops n={i} />
                  {t.flow[f]}
                </button>
              ))}
            </div>
            <p class="small" aria-live="polite" style={{ minHeight: '1.4em' }}>{savedMsg ? `✓ ${t.log.saved}` : ''}</p>
            <div class="row">
              {current && <button class="pill" onClick={async () => { await onSetFlow(date, undefined); onClose(); }}>{t.log.clear}</button>}
              <button class="pill pill-primary" onClick={onClose}>{t.log.done}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
