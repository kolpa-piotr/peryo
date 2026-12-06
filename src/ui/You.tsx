import { useState } from 'preact/hooks';
import type { Store } from '../data/store';
import { DEFAULT_AI_SHARING, type AiSharing, type LifeStage, type Profile, type Settings } from '../data/types';
import { DEFAULT_MY_MEDICINES, INGREDIENT_NAMES, type Ingredient, type Product, type Unit } from '../data/products';
import { randomId } from '../data/crypto';
import type { DayLog, DeviceInfo } from '../data/types';
import { WORKER_URL, type Sync } from '../data/sync';
import { daysCsv, makeBackup, restoreBackup, shareFile } from '../data/backup';
import { ShowPairingQR } from './Pairing';
import { WidgetSetup } from './WidgetSetup';
import type { ISODate } from '../lib/dates';
import { today } from '../lib/dates';
import { t } from '../strings';

const STAGES = Object.keys(t.lifeStage) as LifeStage[];

export function You({ store, sync, profile, settings, products, devices, days, onCrisis }: {
  store: Store; sync: Sync; profile: Profile; settings: Settings; products: Product[];
  devices: DeviceInfo[]; days: Map<ISODate, DayLog>; onCrisis: () => void;
}) {
  const [confirm, setConfirm] = useState(0);
  const [qr, setQr] = useState(false);
  const [msg, setMsg] = useState('');
  const [adding, setAdding] = useState(false);
  const myIds = settings.myMedicines ?? DEFAULT_MY_MEDICINES;
  const toggleMed = (id: string) => store.saveSettings({
    ...settings, myMedicines: myIds.includes(id) ? myIds.filter((x) => x !== id) : [...myIds, id],
  });

  const setStage = (s: LifeStage) =>
    store.saveProfile({ ...profile, lifeStage: s, lifeStageSince: s === profile.lifeStage ? profile.lifeStageSince : today() });

  const exportJson = () =>
    shareFile(new Blob([JSON.stringify(store.exportPlain(), null, 2)], { type: 'application/json' }), `export-${today()}.json`);
  const exportCsv = () => shareFile(new Blob([daysCsv(days.values())], { type: 'text/csv' }), `export-${today()}.csv`);
  const backup = async () => shareFile(await makeBackup(store), `peryo-backup-${today()}.peryo`);
  const restore = async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const r = await restoreBackup(store, await f.text());
      setMsg(t.backup.restored(r.added));
      sync.schedule(500);
    } catch (err) { setMsg((err as Error).message); }
    (e.target as HTMLInputElement).value = '';
  };

  const del = async () => {
    if (confirm < 2) return setConfirm(confirm + 1);
    // Spec: Delete everything wipes both devices and the server copy
    try { await sync.deleteRemote(); } catch { /* offline: the server copy expires with the tombstone later */ }
    await store.wipeEverything();
    location.reload();
  };

  const st = sync.status;
  const ago = (ms?: number) => {
    if (!ms) return t.devices.never;
    const m = Math.round((Date.now() - ms) / 60000);
    return t.devices.last(m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`);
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

      {settings.track.aiTips && (
        <section class="card">
          <h2 class="h2">{t.ai.settingsTitle}</h2>
          <p class="small">{t.ai.settingsSub}</p>
          <div>
            {(Object.keys(DEFAULT_AI_SHARING) as (keyof AiSharing)[]).map((k) => {
              const cur = settings.ai ?? DEFAULT_AI_SHARING;
              return (
                <div class="toggle" key={k}>
                  <div><strong>{t.ai.share[k][0]}</strong><div class="sub">{t.ai.share[k][1]}</div></div>
                  <button class="switch" role="switch" aria-checked={cur[k]} aria-label={`${t.ai.settingsTitle}: ${t.ai.share[k][0]}`}
                    onClick={() => store.saveSettings({ ...settings, ai: { ...cur, [k]: !cur[k] } })} />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {settings.track.painkillers && (
        <section class="card">
          <h2 class="h2">{t.meds.title}</h2>
          <p class="small">{t.meds.sub}</p>
          <div>
            {products.map((m) => (
              <div class="toggle" key={m.id}>
                <div>
                  <strong>{m.name}</strong>
                  <div class="sub">
                    {m.ingredients.map((i) => `${INGREDIENT_NAMES[i.ingredient]} ${i.mg} mg`).join(' + ')} · {m.leaflet ? (m.custom ? t.pk.yourPack : t.meds.checked) : t.meds.notChecked}
                  </div>
                </div>
                <button class="switch" role="switch" aria-checked={myIds.includes(m.id)} aria-label={m.name} onClick={() => toggleMed(m.id)} />
              </div>
            ))}
          </div>
          {adding
            ? <AddMedicine onCancel={() => setAdding(false)} onSave={async (prod) => {
                await store.saveProduct(prod);
                await store.saveSettings({ ...settings, myMedicines: [...myIds, prod.id] });
                setAdding(false);
              }} />
            : <button class="pill" style={{ alignSelf: 'flex-start' }} onClick={() => setAdding(true)}>{t.meds.add}</button>}
        </section>
      )}

      <section class="card">
        <h2 class="h2">{t.devices.title}</h2>
        {!WORKER_URL ? <p class="small">{t.devices.notDeployed}</p> : !st.enabled ? (
          <>
            <p class="small">{t.devices.offIntro}</p>
            <button class="pill pill-primary" style={{ alignSelf: 'flex-start' }} onClick={() => sync.enable()}>{t.devices.turnOn}</button>
          </>
        ) : (
          <>
            <p style={{ fontSize: '17px', fontWeight: 800 }} role="status">{t.devices.status[st.state]}</p>
            <p class="small">{st.state === 'error' && st.error ? st.error : ago(st.lastSync)}</p>
            <div>
              {devices.map((d) => (
                <div class="toggle" key={d.deviceId}>
                  <div><strong>{d.name}{d.deviceId === store.deviceId ? ` (${t.devices.thisDevice})` : ''}</strong><div class="sub">{ago(d.lastSync)}</div></div>
                </div>
              ))}
            </div>
            <div class="row">
              <button class="pill pill-primary" onClick={async () => { await sync.syncNow(); setQr(true); }}>{t.devices.connect}</button>
              <button class="pill" onClick={() => sync.syncNow()}>{t.devices.syncNow}</button>
            </div>
            <button class="pill" style={{ alignSelf: 'flex-start' }} onClick={() => sync.disable()}>{t.devices.turnOff}</button>
          </>
        )}
      </section>
      {qr && <ShowPairingQR store={store} onClose={() => setQr(false)} />}

      <WidgetSetup store={store} settings={settings} syncOn={st.enabled} />

      <section class="card-soft">
        <h2 class="h2">{t.you.yourData}</h2>
        <button class="pill pill-primary" style={{ alignSelf: 'flex-start' }} onClick={backup}>{t.backup.save}</button>
        <p class="disclaimer">{t.backup.saveSub}</p>
        <label class="pill" style={{ alignSelf: 'flex-start', cursor: 'pointer' }}>
          {t.backup.restore}
          <input type="file" accept=".peryo,application/octet-stream,application/json" style={{ position: 'absolute', left: '-9999px' }} onChange={restore} />
        </label>
        {msg && <p class="small" role="status">{msg}</p>}
        <div class="row" style={{ marginTop: '8px' }}>
          <button class="pill" onClick={exportCsv}>{t.backup.exportCsv}</button>
          <button class="pill" onClick={exportJson}>{t.you.export}</button>
        </div>
        <p class="disclaimer">{t.you.exportSub}</p>
        <button class="pill pill-danger" style={{ alignSelf: 'flex-start', marginTop: '8px' }} onClick={del}>
          {confirm === 0 ? t.you.deleteAll : confirm === 1 ? t.you.deleteConfirm : t.you.deleteConfirm2}
        </button>
      </section>

      <button class="tile tile-forest" style={{ minHeight: '80px' }} onClick={onCrisis}>
        <span class="tile-title">{t.crisis.link}</span>
        <span style={{ fontSize: '15px', fontWeight: 600 }}>{t.crisis.linkSub}</span>
      </button>

      <p class="disclaimer">{t.you.version}</p>
      <p class="disclaimer">{t.disclaimer}</p>
    </main>
  );
}

const INGREDIENTS: Ingredient[] = ['ibuprofen', 'naproxen', 'paracetamol', 'ketoprofen', 'dexketoprofen', 'aspirin', 'metamizole', 'drotaverine'];

function AddMedicine({ onSave, onCancel }: { onSave: (p: Product) => void; onCancel: () => void }) {
  const [f, setF] = useState({ name: '', ingredient: 'ibuprofen' as Ingredient, mg: '', unit: 'tablet' as Unit, maxPerDay: '', interval: '', maxDays: '' });
  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).value });
  const num = (v: string, max: number) => { const n = Number(v); return v.trim() && Number.isFinite(n) && n > 0 && n <= max ? n : undefined; };
  const ok = f.name.trim() && num(f.mg, 5000);
  const save = () => {
    if (!ok) return;
    const maxPerDay = num(f.maxPerDay, 20), minIntervalH = num(f.interval, 48), maxDays = num(f.maxDays, 60);
    const anyLeaflet = maxPerDay || minIntervalH || maxDays;
    onSave({
      id: 'c' + randomId(),
      name: f.name.trim(),
      unit: f.unit,
      custom: true,
      ingredients: [{ ingredient: f.ingredient, mg: num(f.mg, 5000)! }],
      leaflet: anyLeaflet ? {
        singleDoseText: 'as on the pack', minIntervalH, intervalText: minIntervalH ? `${minIntervalH} hours` : undefined,
        maxPerDay, maxDays, source: 'your pack', checked: today(),
      } : undefined,
    });
  };
  return (
    <div class="card-soft" style={{ gap: '12px' }}>
      <p class="small">{t.meds.fromPack}</p>
      <div class="field"><label for="mn">{t.meds.name}</label><input id="mn" class="input" value={f.name} onInput={set('name')} /></div>
      <div class="field"><label for="mi">{t.meds.ingredient}</label>
        <select id="mi" class="input" value={f.ingredient} onChange={set('ingredient')}>
          {INGREDIENTS.map((i) => <option key={i} value={i}>{INGREDIENT_NAMES[i]}</option>)}
        </select>
      </div>
      <div class="grid2">
        <div class="field"><label for="mg">{t.meds.mg}</label><input id="mg" class="input" inputMode="numeric" value={f.mg} onInput={set('mg')} /></div>
        <div class="field"><label for="mu">{t.meds.unit}</label>
          <select id="mu" class="input" value={f.unit} onChange={set('unit')}>
            <option value="tablet">Tablet</option><option value="capsule">Capsule</option><option value="sachet">Sachet</option>
          </select>
        </div>
      </div>
      <div class="field"><label for="mx">{t.meds.maxPerDay}</label><input id="mx" class="input" inputMode="numeric" value={f.maxPerDay} onInput={set('maxPerDay')} /></div>
      <div class="field"><label for="mh">{t.meds.interval}</label><input id="mh" class="input" inputMode="numeric" value={f.interval} onInput={set('interval')} /></div>
      <div class="field"><label for="md">{t.meds.maxDays}</label><input id="md" class="input" inputMode="numeric" value={f.maxDays} onInput={set('maxDays')} /></div>
      <div class="row">
        <button class="pill pill-primary" disabled={!ok} onClick={save}>{t.meds.save}</button>
        <button class="pill" onClick={onCancel}>{t.meds.cancel}</button>
      </div>
    </div>
  );
}
