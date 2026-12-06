import { useState } from 'preact/hooks';
import type { Store } from '../data/store';
import type { LifeStage, Profile, Settings } from '../data/types';
import { today } from '../lib/dates';
import { t } from '../strings';

const STAGES = Object.keys(t.lifeStage) as LifeStage[];

export function You({ store, profile, settings }: { store: Store; profile: Profile; settings: Settings }) {
  const [confirm, setConfirm] = useState(0);

  const setStage = (s: LifeStage) =>
    store.saveProfile({ ...profile, lifeStage: s, lifeStageSince: s === profile.lifeStage ? profile.lifeStageSince : today() });

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(store.exportPlain(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `export-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const del = async () => {
    if (confirm < 2) return setConfirm(confirm + 1);
    await store.wipeEverything();
    location.reload();
  };

  return (
    <main class="screen" aria-label={t.you.title}>
      <h1 class="title" style={{ marginTop: '8px' }}>{t.you.title}</h1>

      <section class="card">
        <h2 class="h2">{t.you.lifeStage}</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {STAGES.map((s) => (
            <button key={s} class="opt" aria-pressed={profile.lifeStage === s} onClick={() => setStage(s)}>
              <strong>{t.lifeStage[s][0]}</strong><span>{t.lifeStage[s][1]}</span>
            </button>
          ))}
        </div>
      </section>

      <section class="card">
        <h2 class="h2">{t.you.tracks}</h2>
        <div>
          {(Object.keys(settings.track) as (keyof Settings['track'])[]).map((k) => (
            <div class="toggle" key={k}>
              <div><strong>{t.setup.trackItems[k][0]}</strong><div class="sub">{t.setup.trackItems[k][1]}</div></div>
              <button class="switch" role="switch" aria-checked={settings.track[k]} aria-label={t.setup.trackItems[k][0]}
                onClick={() => store.saveSettings({ ...settings, track: { ...settings.track, [k]: !settings.track[k] } })} />
            </div>
          ))}
        </div>
      </section>

      <section class="card-soft">
        <h2 class="h2">{t.you.yourData}</h2>
        <button class="pill" style={{ alignSelf: 'flex-start' }} onClick={exportJson}>{t.you.export}</button>
        <p class="disclaimer">{t.you.exportSub}</p>
        <button class="pill pill-danger" style={{ alignSelf: 'flex-start', marginTop: '8px' }} onClick={del}>
          {confirm === 0 ? t.you.deleteAll : confirm === 1 ? t.you.deleteConfirm : t.you.deleteConfirm2}
        </button>
      </section>

      <p class="disclaimer">{t.you.version}</p>
      <p class="disclaimer">{t.disclaimer}</p>
    </main>
  );
}
