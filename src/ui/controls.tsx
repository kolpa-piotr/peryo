import type { ComponentChildren } from 'preact';

/** Pick one (tap again to clear). */
export function ChipOne<K extends string>({ options, value, onChange, label, hints }: {
  options: Record<K, string>; value: K | undefined; onChange: (v: K | undefined) => void; label: string; hints?: Record<K, string>;
}) {
  return (
    <div class="chips" role="group" aria-label={label}>
      {(Object.keys(options) as K[]).map((k) => (
        <button key={k} type="button" class={'cbtn' + (hints ? ' stack' : '')} aria-pressed={value === k} onClick={() => onChange(value === k ? undefined : k)}>
          {options[k]}{hints && <small>{hints[k]}</small>}
        </button>
      ))}
    </div>
  );
}

/** Pick any number. */
export function ChipMany<K extends string>({ options, value, onChange, label }: {
  options: Record<K, string>; value: K[] | undefined; onChange: (v: K[]) => void; label: string;
}) {
  const set = new Set(value ?? []);
  return (
    <div class="chips" role="group" aria-label={label}>
      {(Object.keys(options) as K[]).map((k) => (
        <button key={k} type="button" class="cbtn" aria-pressed={set.has(k)}
          onClick={() => { const n = new Set(set); n.has(k) ? n.delete(k) : n.add(k); onChange([...n]); }}>
          {options[k]}
        </button>
      ))}
    </div>
  );
}

/** A yes/no chip. */
export function ChipToggle({ on, onChange, children }: { on: boolean | undefined; onChange: (v: boolean | undefined) => void; children: ComponentChildren }) {
  return <button type="button" class="cbtn" aria-pressed={!!on} onClick={() => onChange(on ? undefined : true)}>{children}</button>;
}

/** A 1..n rating row (tap again to clear). */
export function Rate({ n, value, onChange, label }: { n: number; value: number | undefined; onChange: (v: number | undefined) => void; label: string }) {
  return (
    <div class="rate" role="group" aria-label={label} style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
      {Array.from({ length: n }, (_, i) => i + 1).map((v) => (
        <button key={v} type="button" class="cbtn" aria-pressed={value === v} aria-label={`${label} ${v} of ${n}`} onClick={() => onChange(value === v ? undefined : v)}>{v}</button>
      ))}
    </div>
  );
}

/** Top of every sheet: a clear "‹ Back" on the left, the grabber, and swipe-down-to-close on this bar. */
export function SheetTop({ onBack, label = 'Back' }: { onBack: () => void; label?: string }) {
  let y0: number | null = null;
  return (
    <div class="sheet-top"
      onTouchStart={(e) => { y0 = e.touches[0].clientY; }}
      onTouchEnd={(e) => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 70) onBack(); y0 = null; }}>
      <button class="sheet-back" onClick={onBack} aria-label={label}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        <span>{label}</span>
      </button>
      <span class="grabber" aria-hidden="true" />
      <span class="sheet-top-r" aria-hidden="true" />
    </div>
  );
}
