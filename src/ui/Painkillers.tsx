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

export function PainkillerForm({ date, meds, editing, onSave, onCancel }: {
  date: ISODate; meds: Product[]; editing?: Dose; onSave: (d: Omit<Dose, 'id'> & { id?: string }) => void; onCancel?: () => void;
}) {
  const isToday = date === todayISO();
  const [productId, setProductId] = useState<string | undefined>(editing?.productId ?? (meds.length === 1 ? meds[0].id : undefined));
  const [count, setCount] = useState<string | undefined>(String(editing?.count ?? 1));
  // when: 'now' | 'at' (a clock time) | 'unknown'
  const [when, setWhen] = useState<'now' | 'at' | 'unknown'>(editing ? (editing.timeUnknown ? 'unknown' : 'at') : isToday ? 'now' : 'unknown');
  const [time, setTime] = useState(editing && !editing.timeUnknown ? clock(editing.time) : isToday ? clock(Date.now()) : '');
  const [reason, setReason] = useState<DoseReason | undefined>(editing ? editing.reason : 'cramps');

  if (!meds.length) return <p class="small">{t.pk.noMeds}</p>;
  const all = meds;
  const product = all.find((m) => m.id === productId);
  const n = Number(count);
  const valid = !!product && n >= 1 && n <= 12 && (when !== 'at' || /^\d{1,2}:\d{2}$/.test(time));

  const save = () => {
    if (!valid) return;
    const [y, mo, d] = date.split('-').map(Number);
    let ms: number;
    let unknown = false;
    if (when === 'now') ms = Date.now();
    else if (when === 'at') {
      const [h, mi] = time.split(':').map(Number);
      ms = Math.min(new Date(y, mo - 1, d, h, mi).getTime(), Date.now());
    } else { ms = new Date(y, mo - 1, d, 12, 0).getTime(); unknown = true; }
    onSave({ ...(editing ?? {}), productId: product!.id, count: n, time: ms, timeUnknown: unknown || undefined, date, reason });
  };

  return (
    <>
      <h2 class="h2">{editing ? t.pk.editTitle : t.pk.title}</h2>
      <p class="q">{t.pk.whichQ}</p>
      <ChipOne label={t.pk.whichQ} options={Object.fromEntries(all.map((m) => [m.id, m.name]))} value={productId} onChange={setProductId} />
      <p class="q">{t.pk.howManyQ}</p>
      <div class="stepper" role="group" aria-label={t.pk.howManyQ}>
        <button class="cbtn" aria-label={t.pk.less} disabled={n <= 1} onClick={() => setCount(String(Math.max(1, n - 1)))}>−</button>
        <span class="stepper-n" aria-live="polite">{product ? units(n || 0, product.unit) : n}</span>
        <button class="cbtn" aria-label={t.pk.more} disabled={n >= 12} onClick={() => setCount(String(Math.min(12, (n || 0) + 1)))}>+</button>
      </div>
      <p class="q">{t.pk.whenQ}</p>
      <div class="chips" role="group" aria-label={t.pk.whenQ}>
        {isToday && <button class="cbtn" aria-pressed={when === 'now'} onClick={() => setWhen('now')}>{t.pk.now}</button>}
        <label class="cbtn" style={{ display: 'inline-flex', alignItems: 'center' }} aria-pressed={when === 'at'}>
          <span style={{ position: 'absolute', left: '-9999px' }}>{t.pk.atTime}</span>
          <input type="time" value={time} style={{ font: 'inherit', border: 0, background: 'transparent', color: 'inherit' }}
            onInput={(e) => { const v = (e.target as HTMLInputElement).value; setTime(v); setWhen(v ? 'at' : 'unknown'); }} />
        </label>
        <button class="cbtn" aria-pressed={when === 'unknown'} onClick={() => { setWhen('unknown'); setTime(''); }}>{t.pk.notSure}</button>
      </div>
      {when === 'unknown' && <p class="small">{t.pk.noTimeNote}</p>}
      <p class="q">{t.pk.reasonQ}</p>
      <ChipOne label={t.pk.reasonQ} options={t.pk.reasons} value={reason} onChange={setReason} />
      <div class="row">
        <button class="pill pill-primary" disabled={!valid} onClick={save}>{editing ? t.pk.saveChanges : t.pk.save}</button>
        {onCancel && <button class="pill" onClick={onCancel}>{t.pk.cancel}</button>}
      </div>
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

export function PainkillerPanel({ date, facts, doses, products, onHelped, onRemove, onEdit, onLog }: {
  date: ISODate; facts: PainkillerFacts; doses: Dose[]; products: Product[];
  onHelped: (d: Dose, v: Dose['helped']) => void; onRemove: (d: Dose) => void; onEdit: (d: Dose) => void; onLog: () => void;
}) {
  const now = Date.now();
  const isToday = date === todayISO();
  // the chosen day's doses, plus (on today) anything in the last 24 h
  const shown = doses.filter((d) => d.date === date || (isToday && !d.timeUnknown && d.time > now - 24 * 3_600_000))
    .slice().sort((a, b) => b.time - a.time);
  const recentTotals = isToday ? facts.totals.filter((x) => x.count24 > 0) : [];
  return (
    <>
      <h2 class="h2">{t.pk.todayTitle}</h2>
      {isToday && <SafetyCards safety={facts.safety} />}
      {recentTotals.map((x) => <ProductLines key={x.product.id} total={x} />)}
      {!shown.length && <p class="small">{t.pk.noneThisDay}</p>}
      {shown.map((d) => {
        const p = products.find((x) => x.id === d.productId);
        return (
          <div key={d.id} class="summary dose">
            <p class="line"><strong>{d.timeUnknown ? t.pk.noTime : clock(d.time)}</strong>{d.date !== date ? ` · ${fmtShort(d.date)}` : ''} · {p ? units(d.count, p.unit) : d.count} {p?.name ?? t.pk.unknownProduct}{d.reason ? ` · ${t.pk.reasons[d.reason].toLowerCase()}` : ''}</p>
            <div class="chips" role="group" aria-label={t.pk.helpedQ}>
              <span class="line" style={{ alignSelf: 'center' }}>{t.pk.helpedQ}</span>
              {(['yes', 'partly', 'no'] as const).map((v) => (
                <button key={v} class="cbtn cbtn-sm" aria-pressed={d.helped === v}
                  onClick={() => onHelped(d, d.helped === v ? undefined : v)}>{t.pk.helped[v]}</button>
              ))}
            </div>
            <div class="row">
              <button class="cbtn cbtn-sm" onClick={() => onEdit(d)}>{t.pk.edit}</button>
              <button class="cbtn cbtn-sm cbtn-danger" onClick={() => onRemove(d)}>{t.pk.remove}</button>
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
