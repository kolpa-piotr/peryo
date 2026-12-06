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
