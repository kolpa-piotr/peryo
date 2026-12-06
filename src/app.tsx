import { useEffect, useMemo, useState } from 'preact/hooks';
import { useStore, type Store } from './data/store';
import { predict } from './engine/predict';
import { today as todayISO, type ISODate } from './lib/dates';
import { t } from './strings';
import { Calendar } from './ui/Calendar';
import { IconCalendar, IconInsights, IconPlus, IconToday, IconYou } from './ui/icons';
import { Insights } from './ui/Insights';
import { LogSheet } from './ui/LogSheet';
import { Setup } from './ui/Setup';
import { Today } from './ui/Today';
import { You } from './ui/You';

type Tab = 'today' | 'calendar' | 'insights' | 'you';

export function App({ store }: { store: Store }) {
  const s = useStore(store);
  const [tab, setTab] = useState<Tab>('today');
  const [sheet, setSheet] = useState<{ date: ISODate; period?: boolean } | null>(null);
  // Re-render at midnight-ish when the app comes back to the foreground
  const [now, setNow] = useState(todayISO());
  useEffect(() => {
    const onVis = () => document.visibilityState === 'visible' && setNow(todayISO());
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const p = useMemo(() => predict(s.days.values(), s.profile, now), [s.days, s.profile, now]);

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

  const showPhases = s.settings.track.phases;
  const navBtn = (k: Tab, label: string, Icon: () => preact.JSX.Element) => (
    <button aria-current={tab === k ? 'page' : undefined} aria-label={label} onClick={() => setTab(k)}>
      <Icon />{tab === k && label}
    </button>
  );

  return (
    <div class="app">
      {tab === 'today' && <Today p={p} showPhases={showPhases} onOpenCalendar={() => setTab('calendar')} onLogDate={(d) => setSheet({ date: d, period: true })} />}
      {tab === 'calendar' && <Calendar days={s.days} p={p} showPhases={showPhases} onPick={(d) => setSheet({ date: d, period: true })} />}
      {tab === 'insights' && <Insights p={p} snapshots={s.predictions} />}
      {tab === 'you' && <You store={store} profile={s.profile} />}

      <nav class="nav" aria-label="Main">
        {navBtn('today', t.tabs.today, IconToday)}
        {navBtn('calendar', t.tabs.calendar, IconCalendar)}
        <button class="plus" aria-label={t.tabs.log} onClick={() => setSheet({ date: now })}><IconPlus /></button>
        {navBtn('insights', t.tabs.insights, IconInsights)}
        {navBtn('you', t.tabs.you, IconYou)}
      </nav>

      {sheet && (
        <LogSheet
          date={sheet.date}
          days={s.days}
          startOnPeriod={sheet.period}
          onSetFlow={(d, f) => store.updateDay(d, { flow: f })}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}
