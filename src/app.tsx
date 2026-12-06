import { useEffect, useMemo, useState } from 'preact/hooks';
import { useStore, type Store } from './data/store';
import { predict } from './engine/predict';
import { today as todayISO, type ISODate } from './lib/dates';
import { t } from './strings';
import { Calendar } from './ui/Calendar';
import { CheckIn, type StepKey } from './ui/CheckIn';
import { IconCalendar, IconInsights, IconPlus, IconToday, IconYou } from './ui/icons';
import { Insights } from './ui/Insights';
import { LogSheet } from './ui/LogSheet';
import { Setup } from './ui/Setup';
import { Today } from './ui/Today';
import { You } from './ui/You';

type Tab = 'today' | 'calendar' | 'insights' | 'you';
type SheetView = 'tiles' | 'period' | 'sex' | 'test' | 'note';

export function App({ store }: { store: Store }) {
  const s = useStore(store);
  const [tab, setTab] = useState<Tab>('today');
  const [sheet, setSheet] = useState<{ date: ISODate; view?: SheetView } | null>(null);
  const [checkIn, setCheckIn] = useState<{ date: ISODate; only?: StepKey[] } | null>(null);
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

  // Save the first prediction made for each cycle, for the accuracy stat
  useEffect(() => {
    if (p.status === 'ok' && p.lastStart && p.nextStart && p.rangeStart && p.rangeEnd) {
      store.rememberPrediction({
        fromStart: p.lastStart, madeOn: now, mostLikely: p.nextStart,
        rangeStart: p.rangeStart, rangeEnd: p.rangeEnd, confidence: p.confidence,
      });
    }
  }, [p.lastStart]);

  if (!s.settings.setupDone) return <Setup store={store} />;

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
        />
      )}
      {tab === 'calendar' && (
        <Calendar days={s.days} sex={track.sex ? s.sex : []} p={p} showPhases={showPhases} onPick={(d) => setSheet({ date: d })} />
      )}
      {tab === 'insights' && <Insights p={p} snapshots={s.predictions} />}
      {tab === 'you' && <You store={store} profile={s.profile} settings={s.settings} />}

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
          onUpdateDay={(d, patch) => store.updateDay(d, patch)}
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
    </div>
  );
}
