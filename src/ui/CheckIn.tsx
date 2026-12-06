import { useEffect, useRef, useState } from 'preact/hooks';
import { FLOWS, MOOD_ITEMS, type DayLog, type Flow } from '../data/types';
import { fmtDay, type ISODate } from '../lib/dates';
import { t } from '../strings';
import { ChipMany, ChipOne, ChipToggle, Rate } from './controls';

export type StepKey = 'bleeding' | 'pain' | 'relief' | 'discharge' | 'breasts' | 'mood' | 'skin';
const ALL: StepKey[] = ['bleeding', 'pain', 'relief', 'discharge', 'breasts', 'mood', 'skin'];

const isBleed = (f?: Flow) => f === 'light' || f === 'medium' || f === 'heavy';

interface Props {
  date: ISODate;
  day: DayLog | undefined;
  /** today is most likely a period day (used before she answers the bleeding step) */
  likelyPeriod: boolean;
  /** open just these steps (e.g. the Pain tile) */
  only?: StepKey[];
  onSave: (patch: Partial<DayLog>) => Promise<void>;
  onClose: () => void;
}

/**
 * The 7-step check-in. Each Next saves that step at once, so closing half-way keeps what was answered.
 * Period-only questions (heavy signs, relief) appear only on period days.
 */
export function CheckIn({ date, day, likelyPeriod, only, onSave, onClose }: Props) {
  const [d, setD] = useState<DayLog>(() => ({ ...(day ?? { date }) }));
  const [i, setI] = useState(0);
  const [done, setDone] = useState(false);
  const top = useRef<HTMLDivElement>(null);

  const periodDay = d.flow !== undefined ? isBleed(d.flow) : likelyPeriod;
  const steps = (only ?? ALL).filter((s) => s !== 'relief' || periodDay || only?.includes('relief'));
  const step = steps[Math.min(i, steps.length - 1)];
  const up = (patch: Partial<DayLog>) => setD((x) => ({ ...x, ...patch }));

  useEffect(() => { top.current?.scrollIntoView({ block: 'start' }); }, [i, done]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);

  const fieldsFor = (s: StepKey): (keyof DayLog)[] => ({
    bleeding: ['flow', 'heavySigns'],
    pain: ['cramps', 'otherPain', 'fever', 'impact'],
    relief: ['reliefTried', 'reliefHelped', 'dayShape'],
    discharge: ['discharge', 'dischargeUnusual'],
    breasts: ['breasts', 'breastSide', 'breastChanges'],
    mood: ['mood'],
    skin: ['skin'],
  } as Record<StepKey, (keyof DayLog)[]>)[s];

  const save = async (s: StepKey) => {
    const patch: Partial<DayLog> = {};
    for (const f of fieldsFor(s)) (patch as Record<string, unknown>)[f] = d[f];
    // heavy signs only make sense with bleeding
    if (s === 'bleeding' && !isBleed(d.flow)) patch.heavySigns = undefined;
    if (s === 'breasts' && (!d.breasts || d.breasts === 'none')) patch.breastSide = undefined;
    await onSave(patch);
  };

  const advance = async (saveIt: boolean) => {
    if (saveIt) await save(step);
    if (i + 1 >= steps.length) {
      if (!only) await onSave({ checkInDone: true });
      setDone(true);
    } else setI(i + 1);
  };

  if (done) {
    return (
      <div class="ci" role="dialog" aria-modal="true" aria-label={t.checkin.doneTitle}>
        <div class="ci-inner" ref={top}>
          <div class="spacer" />
          <h1 style={{ fontSize: '56px' }}>{only ? t.log.saved : t.checkin.doneTitle}<span style={{ color: 'var(--pink)' }}>.</span></h1>
          {!only && <p class="sub" style={{ fontSize: '18px' }}>{t.checkin.doneSub}</p>}
          <div class="spacer" />
          <button class="ci-next" onClick={onClose}>{t.checkin.finish}</button>
        </div>
      </div>
    );
  }

  const cramps = d.cramps;
  return (
    <div class="ci" role="dialog" aria-modal="true" aria-label={t.log.tiles.checkIn}>
      <div class="ci-inner" ref={top}>
        <div class="ci-top">
          <button class="ci-close" aria-label={t.checkin.close} onClick={onClose}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
          <div class="ci-prog" aria-hidden="true">{steps.map((s, k) => <span key={s} class={k <= i ? 'on' : ''} />)}</div>
          {steps.length > 1 && <button class="ci-skip" onClick={() => advance(false)}>{t.checkin.skip}</button>}
        </div>
        <p class="ci-step">{steps.length > 1 ? t.checkin.stepOf(i + 1, steps.length, t.checkin.names[step]) : fmtDay(date)}</p>

        {step === 'bleeding' && (
          <>
            <h1>{t.checkin.bleedingQ}</h1>
            <ChipOne label={t.checkin.bleedingQ} options={Object.fromEntries(FLOWS.map((f) => [f, t.flow[f]])) as Record<Flow, string>}
              value={d.flow} onChange={(v) => up({ flow: v })} />
            {isBleed(d.flow) && (
              <div class="ci-panel">
                <p class="q">{t.checkin.heavyQ}</p>
                <ChipMany label={t.checkin.heavyQ} options={t.checkin.heavy} value={d.heavySigns} onChange={(v) => up({ heavySigns: v })} />
              </div>
            )}
          </>
        )}

        {step === 'pain' && (
          <>
            <h1>{t.checkin.painQ}</h1>
            <div class="ci-panel">
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px' }}>
                <span class="big-num">{cramps ?? '–'}</span>
                <span style={{ fontSize: '20px', fontWeight: 700 }}>/ 10{cramps !== undefined && ` · ${t.checkin.crampWords[cramps]}`}</span>
              </div>
              <input type="range" min="0" max="10" step="1" value={cramps ?? 0} aria-label="Cramp strength, 0 to 10"
                onInput={(e) => up({ cramps: Number((e.target as HTMLInputElement).value) })} />
              <div class="scale" aria-hidden="true">{t.checkin.scale.map((x) => <span key={x}>{x}</span>)}</div>
              {cramps !== undefined && <button class="ci-clear" onClick={() => up({ cramps: undefined })}>{t.checkin.clearCramps}</button>}
            </div>
            <p class="q">{t.checkin.otherPainQ}</p>
            <ChipMany label={t.checkin.otherPainQ} options={t.checkin.otherPain} value={d.otherPain} onChange={(v) => up({ otherPain: v })} />
            <div class="chips">
              <ChipToggle on={d.fever} onChange={(v) => up({ fever: v })}>{t.checkin.fever}</ChipToggle>
              <ChipToggle on={d.impact} onChange={(v) => up({ impact: v })}>{t.checkin.impact}</ChipToggle>
            </div>
          </>
        )}

        {step === 'relief' && (
          <>
            <h1>{t.checkin.reliefQ}</h1>
            <ChipMany label={t.checkin.reliefQ} options={t.checkin.reliefTried} value={d.reliefTried} onChange={(v) => up({ reliefTried: v })} />
            {!!d.reliefTried?.length && (
              <>
                <p class="q">{t.checkin.helpedQ}</p>
                <ChipOne label={t.checkin.helpedQ} options={t.checkin.helped} value={d.reliefHelped} onChange={(v) => up({ reliefHelped: v })} />
              </>
            )}
            <p class="q">{t.checkin.dayQ}</p>
            <ChipOne label={t.checkin.dayQ} options={t.checkin.dayShape} value={d.dayShape} onChange={(v) => up({ dayShape: v })} />
          </>
        )}

        {step === 'discharge' && (
          <>
            <h1>{t.checkin.dischargeQ}</h1>
            <ChipOne label={t.checkin.dischargeQ} options={t.checkin.discharge} hints={t.checkin.dischargeHint}
              value={d.discharge} onChange={(v) => up({ discharge: v })} />
            <div class="ci-panel">
              <p class="q">{t.checkin.unusualQ}</p>
              <ChipMany label={t.checkin.unusualQ} options={t.checkin.unusual} value={d.dischargeUnusual} onChange={(v) => up({ dischargeUnusual: v })} />
            </div>
          </>
        )}

        {step === 'breasts' && (
          <>
            <h1>{t.checkin.breastsQ}</h1>
            <ChipOne label={t.checkin.breastsQ} options={t.checkin.breasts} value={d.breasts} onChange={(v) => up({ breasts: v })} />
            {(d.breasts === 'tender' || d.breasts === 'swollen') && (
              <>
                <p class="q">{t.checkin.sideQ}</p>
                <ChipOne label={t.checkin.sideQ} options={t.checkin.side} value={d.breastSide} onChange={(v) => up({ breastSide: v })} />
              </>
            )}
            <div class="ci-panel">
              <p class="q">{t.checkin.changesQ}</p>
              <ChipMany label={t.checkin.changesQ} options={t.checkin.changes} value={d.breastChanges} onChange={(v) => up({ breastChanges: v })} />
            </div>
          </>
        )}

        {step === 'mood' && (
          <>
            <h1>{t.checkin.moodQ}</h1>
            <p class="sub">{t.checkin.moodSub}</p>
            {MOOD_ITEMS.map((m) => (
              <div class="mood-row" key={m}>
                <p class="q">{t.checkin.mood[m]}</p>
                <Rate n={6} label={t.checkin.mood[m]} value={d.mood?.[m]}
                  onChange={(v) => { const mood = { ...(d.mood ?? {}) }; if (v === undefined) delete mood[m]; else mood[m] = v; up({ mood }); }} />
              </div>
            ))}
          </>
        )}

        {step === 'skin' && (
          <>
            <h1>{t.checkin.skinQ}</h1>
            <ChipOne label={t.checkin.skinQ} options={t.checkin.skin} value={d.skin} onChange={(v) => up({ skin: v })} />
          </>
        )}

        <div class="spacer" />
        <button class="ci-next" onClick={() => advance(true)}>{i + 1 >= steps.length ? t.checkin.finish : t.checkin.next}</button>
      </div>
    </div>
  );
}
