import { useState } from 'preact/hooks';
import type { Store } from '../data/store';
import type { LifeStage, Profile, Settings } from '../data/types';
import { DEFAULT_MY_MEDICINES, INGREDIENT_NAMES, type Ingredient, type Product, type Unit } from '../data/products';
import { randomId } from '../data/crypto';
import { today } from '../lib/dates';
import { t } from '../strings';

const STAGES = Object.keys(t.lifeStage) as LifeStage[];

export function You({ store, profile, settings, products, onCrisis }: {
  store: Store; profile: Profile; settings: Settings; products: Product[]; onCrisis: () => void;
}) {
  const [confirm, setConfirm] = useState(0);
  const [adding, setAdding] = useState(false);
  const myIds = settings.myMedicines ?? DEFAULT_MY_MEDICINES;
  const toggleMed = (id: string) => store.saveSettings({
    ...settings, myMedicines: myIds.includes(id) ? myIds.filter((x) => x !== id) : [...myIds, id],
  });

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

      <section class="card-soft">
        <h2 class="h2">{t.you.yourData}</h2>
        <button class="pill" style={{ alignSelf: 'flex-start' }} onClick={exportJson}>{t.you.export}</button>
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
