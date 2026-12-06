import { useEffect, useMemo, useState } from 'preact/hooks';
import { useStore, type Store } from './data/store';
import { predict } from './engine/predict';
import { painkillerFacts } from './engine/painkillers';
import { crisisFlag, healthNotes, type HealthNote } from './engine/health';
import { CrisisScreen, NoteSheet, UrgentSheet } from './ui/Safety';
import type { Sync } from './data/sync';
import { CATALOG, DEFAULT_MY_MEDICINES } from './data/products';
import { today as todayISO, type ISODate } from './lib/dates';
import { t } from './strings';
import { Calendar } from './ui/Calendar';
import { CheckIn, type StepKey } from './ui/CheckIn';
import { IconCalendar, IconInsights, IconPlus, IconToday, IconYou } from './ui/icons';
import { Insights } from './ui/Insights';
import { LogSheet, type View as SheetView } from './ui/LogSheet';
import { Setup } from './ui/Setup';
import { Today } from './ui/Today';
import { You } from './ui/You';

type Tab = 'today' | 'calendar' | 'insights' | 'you';

export function App({ store, sync }: { store: Store; sync: Sync }) {
  const s = useStore(store);
  const [, bump] = useState(0);
  useEffect(() => sync.subscribe(() => bump((n) => n + 1)), [sync]);
  const [tab, setTab] = useState<Tab>('today');
  const [sheet, setSheet] = useState<{ date: ISODate; view?: SheetView } | null>(null);
  const [checkIn, setCheckIn] = useState<{ date: ISODate; only?: StepKey[] } | null>(null);
  const [openNote, setOpenNote] = useState<HealthNote | null>(null);
  const [crisis, setCrisis] = useState(false);
  // Re-read "today" when the app comes back to the foreground (e.g. the next morning)
  const [now, setNow] = useState(todayISO());
  useEffect(() => {
    const onVis = () => document.visibilityState === 'visible' && setNow(todayISO());
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const p = useMemo(
    () => predict(s.days.values(), s.profile, now, { confirmedLong: s.cycleAnswers.map((a) => a.cycleStart) }),
    [s.days, s.profile, s.cycleAnswers, now],
  );

  const products = useMemo(() => [...CATALOG, ...s.customProducts], [s.customProducts]);
  const myIds = s.settings.myMedicines ?? DEFAULT_MY_MEDICINES;
  const meds = products.filter((x) => myIds.includes(x.id));
  // Health notes: code decides, fixed copy explains. A dismissal holds until newer evidence appears.
  const notes = useMemo(
    () => healthNotes({ days: s.days, sex: s.sex, doses: s.doses, profile: s.profile, pred: p, today: now }),
    [s.days, s.sex, s.doses, s.profile, p, now],
  );
  const isDismissed = (n: HealthNote) => s.noteStates.some((x) => x.noteId === n.id && x.evidence >= n.evidence);
  const activeNotes = notes.filter((n) => !isDismissed(n));
  const urgent = activeNotes.find((n) => n.level === 'urgent');
  const topNote = activeNotes.find((n) => n.level === 'check') ?? activeNotes.find((n) => n.level === 'info');
  const dismiss = (n: HealthNote) => store.dismissNote(n.id, n.evidence);

  // Notes: saved encrypted; if the crisis scan matches, the fixed crisis screen opens at once (no AI, ever)
  const saveNote = async (date: ISODate, text: string) => {
    const flagged = crisisFlag(text);
    await store.updateDay(date, { note: text, noteFlagged: flagged || undefined });
    if (flagged) { setSheet(null); setCrisis(true); }
  };

  const pkFacts = painkillerFacts(s.doses, products, Date.now(), now, s.profile.lifeStage, p.lastStart);

  // Save the first prediction made for each cycle, for the accuracy stat
  useEffect(() => {
    if (p.status === 'ok' && p.lastStart && p.nextStart && p.rangeStart && p.rangeEnd) {
      store.rememberPrediction({
        fromStart: p.lastStart, madeOn: now, mostLikely: p.nextStart,
        rangeStart: p.rangeStart, rangeEnd: p.rangeEnd, confidence: p.confidence,
      });
    }
  }, [p.lastStart]);

  if (!s.settings.setupDone) return <Setup store={store} sync={sync} />;

  const track = s.settings.track;
  const showPhases = track.phases;
  const navBtn = (k: Tab, label: string, Icon: () => preact.JSX.Element) => (
    <button aria-current={tab === k ? 'page' : undefined} aria-label={label} onClick={() => setTab(k)}>
      <Icon />{tab === k && label}
    </button>
  );
  // Before she answers the bleeding question, "period day" comes from the prediction (today only)
  const likelyPeriod = (date: ISODate) => date === now && p.phase === 'period';

  return (
    <div class="app">
      {tab === 'today' && (
        <Today
          p={p}
          day={s.days.get(now)}
          track={track}
          onOpenCalendar={() => setTab('calendar')}
          onLogDate={(d) => setSheet({ date: d, view: 'period' })}
          onMissedNo={(start) => store.answerMissedLog(start)}
          onCheckIn={() => setCheckIn({ date: now })}
          pkFacts={pkFacts}
          note={topNote}
          onOpenNote={(n) => setOpenNote(n)}
          onPainkillers={() => setSheet({ date: now, view: s.doses.length ? 'pkStatus' : 'painkiller' })}
        />
      )}
      {tab === 'calendar' && (
        <Calendar days={s.days} sex={track.sex ? s.sex : []} p={p} showPhases={showPhases} onPick={(d) => setSheet({ date: d })} />
      )}
      {tab === 'insights' && (
        <Insights p={p} snapshots={s.predictions} days={s.days} doses={s.doses} products={products}
          sex={track.sex ? s.sex : []} notes={notes} onOpenNote={(n) => setOpenNote(n)} />
      )}
      {tab === 'you' && (
        <You store={store} sync={sync} profile={s.profile} settings={s.settings} products={products}
          devices={s.devices} days={s.days} onCrisis={() => setCrisis(true)} />
      )}

      <nav class="nav" aria-label="Main">
        {navBtn('today', t.tabs.today, IconToday)}
        {navBtn('calendar', t.tabs.calendar, IconCalendar)}
        <button class="plus" aria-label={t.tabs.log} onClick={() => setSheet({ date: now })}><IconPlus /></button>
        {navBtn('insights', t.tabs.insights, IconInsights)}
        {navBtn('you', t.tabs.you, IconYou)}
      </nav>

      {sheet && (
        <LogSheet
          key={sheet.date + (sheet.view ?? '')}
          date={sheet.date}
          start={sheet.view}
          days={s.days}
          sex={s.sex}
          track={track}
          meds={meds}
          products={products}
          doses={s.doses}
          pkFacts={pkFacts}
          onSaveDose={(d) => store.saveDose(d)}
          onDeleteDose={(d) => store.deleteDose(d)}
          onUpdateDay={(d, patch) => store.updateDay(d, patch)}
          onSaveNote={saveNote}
          onSaveSex={(log) => store.saveSex(log)}
          onDeleteSex={(log) => store.deleteSex(log)}
          onOpenCheckIn={(d, only) => { setSheet(null); setCheckIn({ date: d, only }); }}
          onClose={() => setSheet(null)}
        />
      )}

      {checkIn && (
        <CheckIn
          key={checkIn.date + (checkIn.only?.join() ?? '')}
          date={checkIn.date}
          day={s.days.get(checkIn.date)}
          likelyPeriod={likelyPeriod(checkIn.date)}
          only={checkIn.only}
          onSave={(patch) => store.updateDay(checkIn.date, patch)}
          onClose={() => setCheckIn(null)}
        />
      )}

      {openNote && (
        <NoteSheet note={openNote} onClose={() => setOpenNote(null)} onDismiss={async () => { await dismiss(openNote); setOpenNote(null); }} />
      )}

      {/* Safety layer: over every screen. Urgent first, crisis on top of everything. */}
      {urgent && !checkIn && <UrgentSheet note={urgent} onUnderstood={() => dismiss(urgent)} />}
      {crisis && <CrisisScreen onClose={() => setCrisis(false)} />}
    </div>
  );
}
