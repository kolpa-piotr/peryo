import { useState } from 'preact/hooks';
import type { Store } from '../data/store';
import { DEFAULT_SETTINGS, type Activity, type LifeStage, type Profile, type Settings } from '../data/types';
import { isValidISODate, today } from '../lib/dates';
import { requestPersistentStorage } from '../data/db';
import { t } from '../strings';
import { WORKER_URL, type Sync } from '../data/sync';
import { ScanPairing } from './Pairing';

const STAGES = Object.keys(t.lifeStage) as LifeStage[];

function num(v: string, min: number, max: number): number | undefined {
  const n = Number(v);
  return v.trim() && Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : undefined;
}

export function Setup({ store, sync }: { store: Store; sync: Sync }) {
  const [step, setStep] = useState(0);
  const [scan, setScan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pairMsg, setPairMsg] = useState<string | undefined>();

  // iPad: adopt the iPhone's key from the QR code, then pull everything down
  const pair = async (raw: Uint8Array) => {
    setBusy(true);
    try {
      await store.adoptKey(raw);
      raw.fill(0);
      await sync.enable();
      await requestPersistentStorage();
      // When the iPhone's settings arrive, the app switches to Today by itself
      if (!store.state.settings.setupDone) setPairMsg(sync.status.error ?? t.devices.nothingYet);
    } finally { setBusy(false); }
  };
  if (scan) return <ScanPairing busy={busy} message={pairMsg} onCode={pair} onCancel={() => { setScan(false); setPairMsg(undefined); }} />;
  const [f, setF] = useState({ age: '', height: '', weight: '', activity: '' as Activity | '', lastStart: '', cycle: '', period: '' });
  const [stage, setStage] = useState<LifeStage>('cycling');
  const [track, setTrack] = useState<Settings['track']>(DEFAULT_SETTINGS.track);
  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).value });

  const finish = async () => {
    const profile: Profile = {
      lifeStage: stage,
      lifeStageSince: today(),
      age: num(f.age, 10, 70),
      heightCm: num(f.height, 100, 230),
      weightKg: num(f.weight, 25, 250),
      activity: f.activity || undefined,
      usualCycleLength: num(f.cycle, 15, 60),
      usualPeriodLength: num(f.period, 1, 12),
      seedPeriodStart: isValidISODate(f.lastStart) && f.lastStart <= today() ? f.lastStart : undefined,
    };
    await store.saveProfile(profile);
    await store.saveSettings({ setupDone: true, track });
    await requestPersistentStorage();
  };

  if (step === 0) {
    return (
      <div class="welcome" style={{ minHeight: '100dvh' }}>
        <div class="setup">
          <div class="spacer" />
          <h1 class="hero">peryo<span class="dotmark">.</span></h1>
          <p style={{ fontSize: '19px', fontWeight: 600 }}>{t.setup.welcomeSub}</p>
          <div class="spacer" />
          <button class="pill pill-pink" onClick={() => setStep(1)}>{t.setup.start}</button>
          {WORKER_URL && (
            <button class="pill" style={{ borderColor: 'var(--white)', color: 'var(--white)' }} onClick={() => setScan(true)}>{t.devices.alreadyUse}</button>
          )}
          <p style={{ fontSize: '14px', fontWeight: 600, opacity: 0.85 }}>{t.disclaimer}</p>
        </div>
      </div>
    );
  }

  const nav = (last?: boolean) => (
    <div class="row" style={{ justifyContent: 'space-between' }}>
      <button class="pill" onClick={() => setStep(step - 1)}>{t.setup.back}</button>
      <button class="pill pill-primary" onClick={last ? finish : () => setStep(step + 1)}>{last ? t.setup.finish : t.setup.next}</button>
    </div>
  );

  return (
    <div class="setup">
      <div class="steps" aria-label={`Step ${step} of 4`}>{[1, 2, 3, 4].map((i) => <span key={i} class={i <= step ? 'on' : ''} />)}</div>

      {step === 1 && (
        <>
          <h1 class="title">{t.setup.about}</h1>
          <p class="small">{t.setup.optional}</p>
          <div class="field"><label for="age">{t.setup.age}</label><input id="age" class="input" inputMode="numeric" value={f.age} onInput={set('age')} /></div>
          <div class="grid2">
            <div class="field"><label for="h">{t.setup.height}</label><input id="h" class="input" inputMode="numeric" value={f.height} onInput={set('height')} /></div>
            <div class="field"><label for="w">{t.setup.weight}</label><input id="w" class="input" inputMode="decimal" value={f.weight} onInput={set('weight')} /></div>
          </div>
          <div class="field">
            <span class="lbl">{t.setup.activity}</span>
            <div class="seg" role="group" aria-label={t.setup.activity}>
              {(['low', 'moderate', 'high'] as Activity[]).map((a) => (
                <button key={a} aria-pressed={f.activity === a} onClick={() => setF({ ...f, activity: f.activity === a ? '' : a })}>{t.setup.activityOpts[a]}</button>
              ))}
            </div>
          </div>
          <div class="spacer" />
          {nav()}
        </>
      )}

      {step === 2 && (
        <>
          <h1 class="title">{t.setup.cycle}</h1>
          <div class="field">
            <label for="ls">{t.setup.lastStart}</label>
            <input id="ls" class="input" type="date" max={today()} value={f.lastStart} onInput={set('lastStart')} />
            <span class="hint">{t.setup.lastStartHint}</span>
          </div>
          <div class="field">
            <label for="cl">{t.setup.usualCycle}</label>
            <input id="cl" class="input" inputMode="numeric" placeholder="28" value={f.cycle} onInput={set('cycle')} />
            <span class="hint">{t.setup.usualCycleHint}</span>
          </div>
          <div class="field">
            <label for="pl">{t.setup.usualPeriod}</label>
            <input id="pl" class="input" inputMode="numeric" placeholder="5" value={f.period} onInput={set('period')} />
          </div>
          <div class="spacer" />
          {nav()}
        </>
      )}

      {step === 3 && (
        <>
          <h1 class="title">{t.setup.stage}</h1>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {STAGES.map((s) => (
              <button key={s} class="opt" aria-pressed={stage === s} onClick={() => setStage(s)}>
                <strong>{t.lifeStage[s][0]}</strong><span>{t.lifeStage[s][1]}</span>
              </button>
            ))}
          </div>
          <div class="spacer" />
          {nav()}
        </>
      )}

      {step === 4 && (
        <>
          <h1 class="title">{t.setup.track}</h1>
          <p class="small">{t.setup.trackSub}</p>
          <div>
            {(Object.keys(track) as (keyof Settings['track'])[]).map((k) => (
              <div class="toggle" key={k}>
                <div><strong>{t.setup.trackItems[k][0]}</strong><div class="sub">{t.setup.trackItems[k][1]}</div></div>
                <button class="switch" role="switch" aria-checked={track[k]} aria-label={t.setup.trackItems[k][0]}
                  onClick={() => setTrack({ ...track, [k]: !track[k] })} />
              </div>
            ))}
          </div>
          <div class="spacer" />
          {nav(true)}
        </>
      )}
    </div>
  );
}
