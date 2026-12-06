import { useEffect, useRef, useState } from 'preact/hooks';
import { EggMark, LogIcon, type TileKey } from './logIcons';
import { SheetTop } from './controls';
import { addDays, fmtDay, today as todayISO, type ISODate } from '../lib/dates';
import { FLOWS, type DayLog, type Dose, type Flow, type SexLog, type Settings, type TestResult } from '../data/types';
import type { Product } from '../data/products';
import type { PainkillerFacts } from '../engine/painkillers';
import { PainkillerForm, PainkillerPanel } from './Painkillers';
import { t } from '../strings';
import { ChipOne, ChipToggle, Rate } from './controls';
import { Drops } from './icons';
import type { StepKey } from './CheckIn';

export type View = 'tiles' | 'period' | 'sex' | 'test' | 'note' | 'painkiller' | 'pkStatus';

interface Props {
  date: ISODate;
  days: Map<ISODate, DayLog>;
  sex: SexLog[];
  track: Settings['track'];
  start?: View;
  meds: Product[];
  products: Product[];
  doses: Dose[];
  pkFacts: PainkillerFacts;
  onSaveDose: (d: Omit<Dose, 'id'> & { id?: string }) => Promise<void>;
  onDeleteDose: (d: Dose) => Promise<void>;
  onUpdateDay: (date: ISODate, patch: Partial<DayLog>) => Promise<void>;
  onSaveNote: (date: ISODate, text: string) => Promise<void>;
  onSaveSex: (log: Omit<SexLog, 'id'> & { id?: string }) => Promise<void>;
  onDeleteSex: (log: SexLog) => Promise<void>;
  onOpenCheckIn: (date: ISODate, only?: StepKey[]) => void;
  onClose: () => void;
}

/** The + sheet: date chip, then tiles. Anything is two taps away. */
export function LogSheet(props: Props) {
  const { days, sex, track, onUpdateDay, onClose } = props;
  const now = todayISO();
  const [date, setDate] = useState(props.date);
  const [view, setView] = useState<View>(props.start ?? 'tiles');
  const [flash, setFlash] = useState('');
  const [editing, setEditing] = useState<Dose | null>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const day = days.get(date);
  const daySex = sex.filter((s) => s.date === date);

  useEffect(() => {
    sheet.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);

  const savedThenClose = () => { setFlash(t.log.saved); setTimeout(onClose, 450); };
  const yesterday = addDays(now, -1);

  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={t.log.title} tabIndex={-1} ref={sheet}>
        <SheetTop onBack={() => (view !== 'tiles' && view !== props.start ? setView('tiles') : onClose())} />
        <div class="datechips" role="group" aria-label="Date">
          <button class="datechip" aria-pressed={date === now} onClick={() => setDate(now)}>{t.log.dateToday}</button>
          <button class="datechip" aria-pressed={date === yesterday} onClick={() => setDate(yesterday)}>{t.log.dateYesterday}</button>
          <label class="datechip" style={{ display: 'inline-flex', alignItems: 'center' }}>
            <span style={{ position: 'absolute', left: '-9999px' }}>{t.log.pickDate}</span>
            <input type="date" max={now} value={date} onInput={(e) => { const v = (e.target as HTMLInputElement).value; if (v && v <= now) setDate(v); }} />
          </label>
        </div>

        {view !== 'tiles' && (
          <button class="backlink" onClick={() => setView('tiles')}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
            {t.log.allOptions(fmtDay(date))}
          </button>
        )}

        {view === 'tiles' && (
          <Tiles date={date} day={day} daySex={daySex} track={track} doseCount={props.doses.filter((x) => x.date === date).length}
            onPick={(k) => {
              if (k === 'checkIn') props.onOpenCheckIn(date);
              else if (k === 'pain') props.onOpenCheckIn(date, ['pain']);
              else if (k === 'painkiller' && props.doses.some((x) => x.date === date)) setView('pkStatus');
              else setView(k);
            }} />
        )}

        {view === 'period' && (
          <PeriodForm day={day} onPick={async (f) => { await onUpdateDay(date, { flow: f }); savedThenClose(); }}
            onClear={async () => { await onUpdateDay(date, { flow: undefined, heavySigns: undefined }); onClose(); }} />
        )}

        {view === 'sex' && (
          <SexForm date={date} entries={daySex}
            onSave={async (log) => { await props.onSaveSex(log); savedThenClose(); }}
            onDelete={async (log) => { await props.onDeleteSex(log); onClose(); }} />
        )}

        {view === 'test' && (
          <TestForm day={day} onSave={async (patch) => { await onUpdateDay(date, patch); savedThenClose(); }} />
        )}

        {view === 'painkiller' && (
          <PainkillerForm key={editing?.id ?? 'new'} date={editing?.date ?? date} meds={props.meds} editing={editing ?? undefined}
            onCancel={editing || props.doses.some((x) => x.date === date) ? () => { setEditing(null); setView('pkStatus'); } : undefined}
            onSave={async (d) => { await props.onSaveDose(d); setEditing(null); setFlash(t.log.saved); setView('pkStatus'); }} />
        )}

        {view === 'pkStatus' && (
          <PainkillerPanel date={date} facts={props.pkFacts} doses={props.doses} products={props.products}
            onHelped={(d, v) => props.onSaveDose({ ...d, helped: v })}
            onRemove={async (d) => { await props.onDeleteDose(d); setFlash(t.pk.removed); }}
            onEdit={(d) => { setFlash(''); setEditing(d); setView('painkiller'); }}
            onLog={() => { setFlash(''); setEditing(null); setView('painkiller'); }} />
        )}

        {view === 'note' && (
          <NoteForm day={day} onSave={async (note) => { await props.onSaveNote(date, note); savedThenClose(); }} />
        )}

        <p class="small" aria-live="polite" style={{ minHeight: '1.4em' }}>{flash && `✓ ${flash}`}</p>
      </div>
    </div>
  );
}

/* ── Tiles + day summary ──────────────────────────────── */

function Tiles({ date, day, daySex, doseCount, track, onPick }: {
  date: ISODate; day?: DayLog; daySex: SexLog[]; doseCount: number; track: Settings['track']; onPick: (k: TileKey) => void;
}) {
  const tiles: TileKey[] = ['period', 'pain', 'painkiller', 'sex', 'checkIn', 'test', 'note'];
  const visible = tiles.filter((k) =>
    (k !== 'sex' || track.sex) && (k !== 'checkIn' || track.checkIn) && (k !== 'painkiller' || track.painkillers));
  const status: Partial<Record<TileKey, string>> = {
    period: day?.flow ? t.flow[day.flow] : undefined,
    pain: day?.cramps !== undefined ? `${day.cramps}/10` : day?.otherPain?.length ? t.log.status.logged : undefined,
    painkiller: doseCount ? `${doseCount}×` : undefined,
    sex: daySex.length ? (daySex.length === 1 ? t.log.status.logged : `${daySex.length}×`) : undefined,
    checkIn: day?.checkInDone ? t.log.status.done : undefined,
    test: day?.lhTest ? `LH ${day.lhTest === 'positive' ? '+' : '–'}` : day?.pregnancyTest ? t.log.status.logged : undefined,
    note: day?.note ? t.log.status.written : undefined,
  };
  return (
    <>
      <h2 class="h2">{fmtDay(date)}</h2>
      <DaySummary day={day} daySex={daySex} doseCount={doseCount} onOpen={onPick} />
      <div class="tiles">
        {visible.map((k) => (
          <button key={k} class={'logtile' + (status[k] ? ' on' : '')} onClick={() => onPick(k)}
            aria-label={`${t.log.tiles[k]}${status[k] ? ', ' + status[k] : ''}`}>
            <LogIcon k={k} day={day} sex={daySex} size={40} />
            <span class="lt-l">{t.log.tiles[k]}{status[k] && <small class="lt-st">{status[k]}</small>}</span>
          </button>
        ))}
      </div>
    </>
  );
}

export function DaySummary({ day, daySex, doseCount = 0, onOpen }: { day?: DayLog; daySex: SexLog[]; doseCount?: number; onOpen?: (k: TileKey) => void }) {
  const lines: [TileKey | 'egg', string, string][] = [];
  if (day?.flow) lines.push(['period', t.log.tiles.period, t.flow[day.flow]]);
  if (day?.cramps !== undefined || day?.otherPain?.length) {
    const parts = [day.cramps !== undefined ? `cramps ${day.cramps}/10` : '', ...(day.otherPain ?? []).map((p) => t.checkin.otherPain[p].toLowerCase())].filter(Boolean);
    lines.push(['pain', t.log.tiles.pain, parts.join(', ')]);
  }
  if (doseCount) lines.push(['painkiller', t.log.tiles.painkiller, doseCount === 1 ? '1 logged' : `${doseCount} logged`]);
  if (day?.checkInDone) lines.push(['checkIn', t.day.checkInDone, '✓']);
  if (day?.lhTest) lines.push(['test', t.day.tests.lh, t.test[day.lhTest]]);
  if (day?.lhTest === 'positive') lines.push(['egg', t.log.eggFromLh, t.log.eggFromLhSub]);
  if (day?.pregnancyTest) lines.push(['test', t.day.tests.pregnancy, t.test[day.pregnancyTest]]);
  if (daySex.length) lines.push(['sex', t.day.sexEntry, daySex.map((s) => t.sex.kind[s.kind]).join(', ')]);
  if (day?.note) lines.push(['note', t.day.note, day.note.length > 48 ? day.note.slice(0, 48) + '…' : day.note]);
  return (
    <div class="summary">
      {lines.length === 0
        ? <p class="line">{t.day.nothing}</p>
        : lines.map(([k, label, v], i) => {
          const inner = (
            <>
              {k === 'egg' ? <span class="sl-ic"><EggMark size={22} /></span> : <span class="sl-ic"><LogIcon k={k} day={day} sex={daySex} size={24} /></span>}
              <span><strong>{label}</strong> · {v}</span>
              {onOpen && k !== 'egg' && <span class="sl-go" aria-hidden="true">›</span>}
            </>
          );
          return onOpen && k !== 'egg'
            ? <button class="line sline sbtn" key={i} onClick={() => onOpen(k)} aria-label={`${label}: ${v}. ${t.log.editHint}`}>{inner}</button>
            : <p class="line sline" key={i}>{inner}</p>;
        })}
    </div>
  );
}

/* ── Period ───────────────────────────────────────────── */

function PeriodForm({ day, onPick, onClear }: { day?: DayLog; onPick: (f: Flow) => void; onClear: () => void }) {
  const current = day?.flow;
  return (
    <>
      <h2 class="h2">{t.log.flowQ}</h2>
      <div class="flows" role="group" aria-label={t.log.flowQ}>
        {FLOWS.map((f, i) => (
          <button key={f} class="flow" aria-pressed={current === f} onClick={() => onPick(f)}>
            <Drops n={i} />
            {t.flow[f]}
          </button>
        ))}
      </div>
      {current && <button class="pill" style={{ alignSelf: 'flex-start' }} onClick={onClear}>{t.log.clear}</button>}
    </>
  );
}

/* ── Sex ──────────────────────────────────────────────── */

function SexForm({ date, entries, onSave, onDelete }: {
  date: ISODate; entries: SexLog[];
  onSave: (log: Omit<SexLog, 'id'> & { id?: string }) => void; onDelete: (log: SexLog) => void;
}) {
  const [editing, setEditing] = useState<SexLog | null>(entries[entries.length - 1] ?? null);
  const [f, setF] = useState<Omit<SexLog, 'id'> & { id?: string }>(() => editing ?? { date, kind: 'partner' });
  const up = (p: Partial<SexLog>) => setF((x) => ({ ...x, ...p }));
  const newEntry = () => { setEditing(null); setF({ date, kind: 'partner' }); };

  return (
    <>
      <h2 class="h2">{t.sex.title}</h2>
      {entries.length > 0 && (
        <div class="chips">
          {entries.map((e, i) => (
            <button key={e.id} class="cbtn" aria-pressed={editing?.id === e.id} onClick={() => { setEditing(e); setF(e); }}>
              {i + 1}. {t.sex.kind[e.kind]}
            </button>
          ))}
          <button class="cbtn" aria-pressed={!editing} onClick={newEntry}>+ New</button>
        </div>
      )}
      <p class="q">{t.sex.kindQ}</p>
      <ChipOne label={t.sex.kindQ} options={t.sex.kind} value={f.kind} onChange={(v) => up({ kind: v ?? 'partner' })} />
      {f.kind === 'partner' && (
        <>
          <p class="q">{t.sex.protectionQ}</p>
          <ChipOne label={t.sex.protectionQ} options={t.sex.protection} value={f.protection} onChange={(v) => up({ protection: v })} />
        </>
      )}
      <p class="q">{t.sex.desireQ}</p>
      <Rate n={5} label={t.sex.desireQ} value={f.desire} onChange={(v) => up({ desire: v })} />
      <div class="scale" style={{ color: 'var(--muted)' }} aria-hidden="true">{t.sex.desireScale.map((x) => <span key={x}>{x}</span>)}</div>
      {f.kind !== 'none' && (
        <>
          <p class="q">{t.sex.anyQ}</p>
          <div class="chips">
            <ChipToggle on={f.painDuring} onChange={(v) => up({ painDuring: v })}>{t.sex.painDuring}</ChipToggle>
            <ChipToggle on={f.bleedingAfter} onChange={(v) => up({ bleedingAfter: v })}>{t.sex.bleedingAfter}</ChipToggle>
            <ChipToggle on={f.dryness} onChange={(v) => up({ dryness: v })}>{t.sex.dryness}</ChipToggle>
          </div>
        </>
      )}
      <p class="disclaimer">{t.sex.privacy}</p>
      <div class="row">
        <button class="pill pill-primary" onClick={() => onSave(f.kind === 'partner' ? f : { ...f, protection: undefined })}>{t.sex.save}</button>
        {editing && <button class="pill" onClick={() => onDelete(editing)}>{t.sex.delete}</button>}
      </div>
    </>
  );
}

/* ── Test ─────────────────────────────────────────────── */

function TestForm({ day, onSave }: { day?: DayLog; onSave: (patch: Partial<DayLog>) => void }) {
  const [kind, setKind] = useState<'lh' | 'pregnancy'>(day?.pregnancyTest && !day?.lhTest ? 'pregnancy' : 'lh');
  const field = kind === 'lh' ? 'lhTest' : 'pregnancyTest';
  const current = day?.[field];
  const pick = (r: TestResult) => onSave({ [field]: r });
  return (
    <>
      <h2 class="h2">{t.test.title}</h2>
      <p class="q">{t.test.typeQ}</p>
      <ChipOne label={t.test.typeQ} options={{ lh: t.test.lh, pregnancy: t.test.pregnancy }} value={kind} onChange={(v) => v && setKind(v)} />
      <p class="q">{t.test.resultQ}</p>
      <div class="chips" role="group" aria-label={t.test.resultQ}>
        <button class="cbtn" aria-pressed={current === 'negative'} onClick={() => pick('negative')}>{t.test.negative}</button>
        <button class="cbtn" aria-pressed={current === 'positive'} onClick={() => pick('positive')}>{t.test.positive}</button>
      </div>
      {current && <button class="pill" style={{ alignSelf: 'flex-start' }} onClick={() => onSave({ [field]: undefined })}>{t.test.clear}</button>}
    </>
  );
}

/* ── Note ─────────────────────────────────────────────── */

function NoteForm({ day, onSave }: { day?: DayLog; onSave: (note: string) => void }) {
  const [text, setText] = useState(day?.note ?? '');
  return (
    <>
      <h2 class="h2">{t.note.title}</h2>
      <label style={{ position: 'absolute', left: '-9999px' }} for="note">{t.note.title}</label>
      <textarea id="note" class="textarea" placeholder={t.note.placeholder} value={text} maxLength={2000}
        onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
      <p class="disclaimer">{t.note.sub}</p>
      <div class="row">
        <button class="pill pill-primary" onClick={() => onSave(text.trim())}>{t.note.save}</button>
        {day?.note && <button class="pill" onClick={() => onSave('')}>{t.note.remove}</button>}
      </div>
    </>
  );
}
