import { useState } from 'preact/hooks';
import type { Dose, DoseReason } from '../data/types';
import { INGREDIENT_NAMES, units, type Ingredient, type Product } from '../data/products';
import type { PainkillerFacts, ProductTotal, Safety } from '../engine/painkillers';
import { fmtShort, today as todayISO, type ISODate } from '../lib/dates';
import { t } from '../strings';
import { ChipOne } from './controls';

export function clock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function ago(minutes: number): string {
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const h = Math.floor(minutes / 60), m = minutes % 60;
  if (h >= 48) return `${Math.round(h / 24)} days ago`;
  return m ? `${h} h ${m} min ago` : `${h} h ago`;
}

function joinNames(ps: Product[]): string {
  const n = ps.map((p) => p.name);
  return n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
}

/* ── Log form ─────────────────────────────────────────── */

export function PainkillerForm({ date, meds, onSave }: {
  date: ISODate; meds: Product[]; onSave: (d: Omit<Dose, 'id'>) => void;
}) {
  const isToday = date === todayISO();
  const [productId, setProductId] = useState<string | undefined>(meds.length === 1 ? meds[0].id : undefined);
  const [count, setCount] = useState<string | undefined>('1');
  const [useNow, setUseNow] = useState(isToday);
  const [time, setTime] = useState(isToday ? clock(Date.now()) : '12:00');
  const [reason, setReason] = useState<DoseReason | undefined>('cramps');

  if (!meds.length) return <p class="small">{t.pk.noMeds}</p>;
  const product = meds.find((m) => m.id === productId);

  const save = () => {
    if (!product || !count) return;
    let ms = Date.now();
    if (!useNow) {
      const [y, mo, d] = date.split('-').map(Number);
      const [h, mi] = time.split(':').map(Number);
      ms = new Date(y, mo - 1, d, h, mi).getTime();
      if (ms > Date.now()) ms = Date.now();
    }
    onSave({ productId: product.id, count: Number(count), time: ms, date, reason });
  };

  return (
    <>
      <h2 class="h2">{t.pk.title}</h2>
      <p class="q">{t.pk.whichQ}</p>
      <ChipOne label={t.pk.whichQ} options={Object.fromEntries(meds.map((m) => [m.id, m.name]))} value={productId} onChange={setProductId} />
      <p class="q">{t.pk.howManyQ}</p>
      <ChipOne label={t.pk.howManyQ} options={{ '1': '1', '2': '2', '3': '3', '4': '4' }} value={count} onChange={setCount} />
      <p class="q">{t.pk.whenQ}</p>
      <div class="chips">
        {isToday && <button class="cbtn" aria-pressed={useNow} onClick={() => setUseNow(true)}>{t.pk.now}</button>}
        <label class="cbtn" style={{ display: 'inline-flex', alignItems: 'center' }} aria-pressed={!useNow}>
          <span style={{ position: 'absolute', left: '-9999px' }}>Time</span>
          <input type="time" value={time} style={{ font: 'inherit', border: 0, background: 'transparent', color: 'inherit' }}
            onInput={(e) => { setTime((e.target as HTMLInputElement).value); setUseNow(false); }} />
        </label>
      </div>
      <p class="q">{t.pk.reasonQ}</p>
      <ChipOne label={t.pk.reasonQ} options={t.pk.reasons} value={reason} onChange={setReason} />
      <button class="pill pill-primary" style={{ alignSelf: 'flex-start' }} disabled={!product || !count} onClick={save}>{t.pk.save}</button>
      <p class="disclaimer">{t.pk.standing}</p>
    </>
  );
}

/* ── Safety cards (fixed copy) ────────────────────────── */

export function SafetyCards({ safety }: { safety: Safety[] }) {
  if (!safety.length) return null;
  return (
    <>
      {safety.map((s) => {
        const copy = t.safety[s.key];
        const names = joinNames(s.products);
        let body: string;
        switch (s.key) {
          case 'over_max': body = t.safety.over_max.body(names); break;
          case 'two_nsaids': body = t.safety.two_nsaids.body(names); break;
          case 'two_paracetamol': body = t.safety.two_paracetamol.body(names, s.value ?? 0); break;
          case 'consecutive_days': body = t.safety.consecutive_days.body(names, s.value ?? 0, s.products[0].leaflet?.maxDays ?? 0); break;
          default: body = (copy.body as () => string)();
        }
        const urgent = s.level === 'urgent';
        return (
          <div key={s.key} role={urgent ? 'alert' : 'note'} class="prompt"
            style={urgent ? { background: 'var(--berry)', borderColor: 'var(--berry)', color: 'var(--white)' } : undefined}>
            <p style={{ fontSize: '18px', fontWeight: 800 }}>{copy.title}</p>
            <p style={{ fontSize: '16px', fontWeight: 600 }}>{body}</p>
          </div>
        );
      })}
    </>
  );
}

/* ── Status panel ─────────────────────────────────────── */

function ProductLines({ total }: { total: ProductTotal }) {
  const { product, count24, mg24 } = total;
  const L = product.leaflet;
  const what = Object.entries(mg24).map(([ing, mg]) => `${INGREDIENT_NAMES[ing as Ingredient]} ${mg!.toLocaleString('en-GB')} mg`).join(' + ');
  const perUnit = product.ingredients.map((i) => `${i.mg} mg`).join(' + ');
  const breakdown = `${count24} × ${perUnit}`;
  return (
    <div class="card-soft" style={{ gap: '6px' }}>
      <p style={{ fontSize: '17px', fontWeight: 800 }}>{product.name}</p>
      {count24 > 0 && <p class="small">{t.pk.logged24(what, breakdown)}</p>}
      {total.minutesSinceLast !== undefined && (
        <p class="small">{t.pk.lastAgo(product.name, ago(total.minutesSinceLast), L?.intervalText ?? (L?.minIntervalH ? `${L.minIntervalH} hours` : undefined))}</p>
      )}
      {L ? (
        <>
          {!product.custom && <p class="small">{t.pk.leafletDose(L.firstDoseText, L.singleDoseText, L.intervalText)}</p>}
          {L.maxPerDay !== undefined && <p class="small">{t.pk.leafletMax(units(L.maxPerDay, product.unit))}</p>}
          <p class="disclaimer">{product.custom ? t.pk.yourPack : t.pk.source(L.source, fmtShort(L.checked) + ' ' + L.checked.slice(0, 4))}</p>
        </>
      ) : (
        <p class="disclaimer">{t.pk.noLeaflet}</p>
      )}
    </div>
  );
}

export function PainkillerPanel({ facts, doses, products, onHelped, onRemove, onLog }: {
  facts: PainkillerFacts; doses: Dose[]; products: Product[];
  onHelped: (d: Dose, v: Dose['helped']) => void; onRemove: (d: Dose) => void; onLog: () => void;
}) {
  const now = Date.now();
  const recent = doses.filter((d) => d.time > now - 24 * 3_600_000).slice().reverse();
  const recentTotals = facts.totals.filter((x) => x.count24 > 0);
  return (
    <>
      <h2 class="h2">{t.pk.todayTitle}</h2>
      <SafetyCards safety={facts.safety} />
      {recentTotals.map((x) => <ProductLines key={x.product.id} total={x} />)}
      {recent.map((d) => {
        const p = products.find((x) => x.id === d.productId);
        return (
          <div key={d.id} class="summary">
            <p class="line"><strong>{clock(d.time)}</strong> · {p ? units(d.count, p.unit) : d.count} {p?.name}{d.reason ? ` · ${t.pk.reasons[d.reason].toLowerCase()}` : ''}</p>
            <div class="chips" role="group" aria-label={t.pk.helpedQ}>
              <span class="line" style={{ alignSelf: 'center' }}>{t.pk.helpedQ}</span>
              {(['yes', 'partly', 'no'] as const).map((v) => (
                <button key={v} class="cbtn" style={{ minHeight: '44px', padding: '0 14px', fontSize: '15px' }} aria-pressed={d.helped === v}
                  onClick={() => onHelped(d, d.helped === v ? undefined : v)}>{t.pk.helped[v]}</button>
              ))}
              <button class="cbtn" style={{ minHeight: '44px', padding: '0 14px', fontSize: '15px' }} onClick={() => onRemove(d)}>{t.pk.remove}</button>
            </div>
          </div>
        );
      })}
      {facts.daysWithPainkillers > 0 && <p class="small">{t.pk.daysCycle(facts.daysWithPainkillers)}</p>}
      <button class="pill pill-primary" style={{ alignSelf: 'flex-start' }} onClick={onLog}>{t.pk.logOne}</button>
      <p class="disclaimer">{t.pk.standing}</p>
    </>
  );
}
