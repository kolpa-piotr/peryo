import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useStore, type Store } from './data/store';
import { predict } from './engine/predict';
import { painkillerFacts } from './engine/painkillers';
import { crisisFlag, healthNotes, type HealthNote } from './engine/health';
import { CrisisScreen, NoteSheet, UrgentSheet } from './ui/Safety';
import type { Sync } from './data/sync';
import { CATALOG, DEFAULT_MY_MEDICINES } from './data/products';
import { addDays, today as todayISO, weekdayMon, type ISODate } from './lib/dates';
import { DEFAULT_AI_SHARING } from './data/types';
import { outlook as buildOutlook } from './engine/forecast';
import { buildFacts } from './ai/facts';
import { askPeryo, makeAnalysis, makeTip, proxyCaller, type AiErrorCode } from './ai/client';
import { templateAnalysis, templateTip } from './ai/templates';
import { AiOverview, AskPeryo, SentSheet } from './ui/Ai';
import { NextPeriods, OutlookCard, Planner, SymptomChart } from './ui/Forecast';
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

  // ── Phase 6: forecasts (code) + AI explanations ──
  const track0 = s.settings.track;
  const o = useMemo(() => buildOutlook(p, s.days, now, 30), [p, s.days, now]);
  const sharing = s.settings.ai ?? DEFAULT_AI_SHARING;
  const facts = useMemo(
    () => buildFacts({ p, days: s.days, sex: track0.sex ? s.sex : [], doses: s.doses, products, profile: s.profile, sharing, today: now }),
    [p, s.days, s.sex, s.doses, products, s.profile, sharing, now, track0.sex],
  );
  const aiOn = track0.aiTips && sync.status.available && sync.status.enabled;
  const week = addDays(now, -weekdayMon(now));
  const analysisKey = `analysis:${p.lastStart ?? 'none'}:${week}`;
  const tipKey = `tip:${week}`;
  const latest = (kind: 'analysis' | 'tip') => [...s.insights].reverse().find((i) => i.kind === kind && i.source === 'ai');
  const analysis = s.insights.find((i) => i.key === analysisKey) ?? latest('analysis');
  const tip = s.insights.find((i) => i.key === tipKey);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<AiErrorCode | undefined>();
  const [showSent, setShowSent] = useState(false);
  const tried = useRef(new Set<string>());
  const usableCycles = p.cycles.filter((c) => !c.missedLogSuspect).length;

  const runAnalysis = async () => {
    setAiBusy(true); setAiError(undefined);
    try {
      const r = await makeAnalysis(proxyCaller(store.keys.dataKey), facts, analysisKey);
      if (r.insight.source === 'ai') await store.saveInsight(r.insight);
      setAiError(r.error);
    } finally { setAiBusy(false); }
  };
  // Once a week (and right after a new period starts): a fresh overview and tip. Only AI results are saved —
  // a failed try is retried next time the app opens. The fixed fallback is always computed live.
  useEffect(() => {
    if (!aiOn || p.status !== 'ok' || !s.ready) return;
    const timer = setTimeout(async () => {
      if (usableCycles >= 2 && !s.insights.some((i) => i.key === analysisKey) && !tried.current.has(analysisKey)) {
        tried.current.add(analysisKey);
        await runAnalysis();
      }
      if (!s.insights.some((i) => i.key === tipKey) && !tried.current.has(tipKey)) {
        tried.current.add(tipKey);
        const r = await makeTip(proxyCaller(store.keys.dataKey), facts, tipKey);
        if (r.insight.source === 'ai') await store.saveInsight(r.insight);
      }
    }, 4000); // let the first sync finish, so iPhone and iPad don't both write the same week
    return () => clearTimeout(timer);
  }, [aiOn, analysisKey, tipKey, p.status, usableCycles]);

  const onAsk = async (q: string) => {
    if (crisisFlag(q)) { setCrisis(true); return null; } // fixed crisis screen, the question is never sent
    const r = await askPeryo(proxyCaller(store.keys.dataKey), facts, q);
    return { answer: r.answer.answer, ai: r.ai, error: r.error };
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
          outlook={<OutlookCard o={o} tip={aiOn ? tip : undefined} tipFallback={aiOn && tip ? undefined : templateTip(facts)} />}
        />
      )}
      {tab === 'calendar' && (
        <Calendar days={s.days} sex={track.sex ? s.sex : []} p={p} showPhases={showPhases} onPick={(d) => setSheet({ date: d })} />
      )}
      {tab === 'insights' && (
        <Insights p={p} snapshots={s.predictions} days={s.days} doses={s.doses} products={products}
          sex={track.sex ? s.sex : []} notes={notes} onOpenNote={(n) => setOpenNote(n)}
          top={p.status === 'ok' && (
            <>
              {usableCycles >= 2 && (track.aiTips
                ? <AiOverview insight={aiOn ? analysis : undefined} fallback={templateAnalysis(facts)} aiOn={aiOn} busy={aiBusy} error={aiError}
                    onRefresh={runAnalysis} onShowSent={() => setShowSent(true)} />
                : null)}
              <NextPeriods p={p} today={now} showPhases={showPhases} />
              <SymptomChart o={o} showPhases={showPhases} />
              <Planner o={o} today={now} />
            </>
          )}
          bottom={aiOn && p.status === 'ok' ? <AskPeryo onAsk={onAsk} /> : undefined} />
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
      {showSent && <SentSheet facts={facts} onClose={() => setShowSent(false)} />}
      {crisis && <CrisisScreen onClose={() => setCrisis(false)} />}
    </div>
  );
}
