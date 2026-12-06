import { useState } from 'preact/hooks';
import { SheetTop } from './controls';
import type { Certainty as C, Reason } from '../engine/certainty';
import type { Confidence } from '../engine/predict';
import { t } from '../strings';
import { useEsc } from './Safety';

const FILLED: Record<Confidence, number> = { low: 1, medium: 2, high: 3 };

function Meter({ level }: { level: Confidence }) {
  return (
    <span class="cmeter" aria-hidden="true">
      {[1, 2, 3].map((i) => <i key={i} class={i <= FILLED[level] ? 'on' : ''} />)}
    </span>
  );
}

function shortOf(r: Reason): string {
  const s = t.certainty.short;
  switch (r.id) {
    case 'few_cycles': return s.few_cycles(r.n);
    case 'varied': return s.varied(r.min, r.max);
    case 'steady': return s.steady(r.n);
    default: return s[r.id];
  }
}

export function reasonText(r: Reason): string {
  const s = t.certainty.reason;
  switch (r.id) {
    case 'few_cycles': return s.few_cycles(r.n);
    case 'varied': return s.varied(r.min, r.max);
    case 'steady': return s.steady(r.n, r.min, r.max);
    case 'left_out': return s.left_out(r.n);
    case 'late': return s.late(r.days);
    default: return s[r.id]();
  }
}

export function betterText(c: C, hormonal: boolean): string[] {
  const b = c.better, n = t.certainty.next;
  switch (b.id) {
    case 'after': return [n.after(b.periods, b.to)];
    case 'steadier': return [n.steadier];
    case 'when_it_starts': return hormonal ? [n.when_it_starts] : [n.when_it_starts, n.lateCheck];
    case 'already': return [n.already];
  }
}

/** One tappable line under the next-period card: ●●○ Fairly sure · 2 cycles logged › */
export function CertaintyStrip({ c, hormonal }: { c: C; hormonal: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button class="cstrip" onClick={() => setOpen(true)} aria-label={`${t.certainty.title} ${t.certainty.level[c.level]}. ${c.reasons.map(reasonText).join(' ')}`}>
        <Meter level={c.level} />
        <span class="cstrip-l">{t.certainty.level[c.level]}</span>
        {c.reasons[0] && <span class="cstrip-r">· {shortOf(c.reasons[0])}</span>}
        <span class="cstrip-go" aria-hidden="true">›</span>
      </button>
      {open && <CertaintySheet c={c} hormonal={hormonal} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Same explanation as a small card (Insights → Ahead). */
export function CertaintyCard({ c, hormonal }: { c: C; hormonal: boolean }) {
  return (
    <section class="card ccard" aria-label={t.certainty.title}>
      <div class="ccard-top">
        <p class="label">{t.certainty.title}</p>
        <span class="ccard-lvl"><Meter level={c.level} /> {t.certainty.level[c.level]}</span>
      </div>
      <Body c={c} hormonal={hormonal} />
    </section>
  );
}

function Body({ c, hormonal }: { c: C; hormonal: boolean }) {
  return (
    <>
      {!c.reasons.some((r) => r.id === 'late') && <p class="cwin">{t.certainty.window(c.windowDays)}</p>}
      <p class="label" style={{ marginTop: '6px' }}>{t.certainty.why}</p>
      <ul class="creasons">{c.reasons.map((r) => <li key={r.id}>{reasonText(r)}</li>)}</ul>
      <p class="label" style={{ marginTop: '6px' }}>{t.certainty.better}</p>
      {betterText(c, hormonal).map((s) => <p key={s} class="cbetter">{s}</p>)}
    </>
  );
}

export function CertaintySheet({ c, hormonal, onClose }: { c: C; hormonal: boolean; onClose: () => void }) {
  useEsc(onClose);
  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={t.certainty.title}>
        <SheetTop onBack={onClose} />
        <span class="ccard-lvl" style={{ alignSelf: 'flex-start' }}><Meter level={c.level} /> {t.certainty.level[c.level]}</span>
        <h2 class="title" style={{ fontSize: '30px' }}>{t.certainty.title}</h2>
        <Body c={c} hormonal={hormonal} />
        <p class="disclaimer">{t.forecast.notPromise}</p>
        <button class="pill pill-primary" style={{ alignSelf: 'flex-start' }} onClick={onClose}>{t.health.gotIt}</button>
      </div>
    </div>
  );
}
