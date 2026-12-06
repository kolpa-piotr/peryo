/** AI bits (phase 6): one short line on top of the visuals, Ask Peryo sheet, "See what's sent". Never blocks the UI. */
import { SheetTop } from './controls';
import { useEffect, useRef, useState } from 'preact/hooks';
import { addDays, diffDays, fmtRange, type ISODate } from '../lib/dates';
import { QUICK_QUESTIONS, type QuickAnswer, type QuickId, type Visual } from '../ai/quick';
import type { BriefBody, Insight, TipBody } from '../data/types';
import type { Fact } from '../ai/facts';
import { SYSTEM } from '../ai/prompt';
import { t } from '../strings';

function useEsc(onClose: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
}

export function Sparkle({ size = 14 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0c.6 4.2 1.8 5.4 6 6-4.2.6-5.4 1.8-6 6-.6-4.2-1.8-5.4-6-6 4.2-.6 5.4-1.8 6-6zM13.5 10c.25 1.6.9 2.25 2.5 2.5-1.6.25-2.25.9-2.5 2.5-.25-1.6-.9-2.25-2.5-2.5 1.6-.25 2.25-.9 2.5-2.5z" fill="currentColor" /></svg>;
}

/** The one-line tip under the Today strip. */
export function TipLine({ tip, fallback }: { tip?: Insight; fallback: TipBody }) {
  const b = (tip?.body as TipBody | undefined) ?? fallback;
  if (!b.text) return null;
  return (
    <p class="ai-line">
      <span class="ai-spark"><Sparkle size={13} /></span>
      <span>{b.text}</span>
    </p>
  );
}

/** Insights → Ahead: headline + one sentence. */
export function BriefCard({ insight, fallback, onAsk, onShowSent }: {
  insight?: Insight; fallback: BriefBody; onAsk: () => void; onShowSent: () => void; aiOn?: boolean;
}) {
  const b = (insight?.body as BriefBody | undefined) ?? fallback;
  const isAi = insight?.source === 'ai';
  return (
    <section class="brief">
      <span class="brief-top"><Sparkle size={14} />{isAi ? t.ai.byAi : t.ai.title}</span>
      <h2 class="brief-h">{b.headline}</h2>
      <p class="brief-t">{b.text}</p>
      <div class="brief-actions">
        <button class="pill pill-sm" onClick={onAsk}><Sparkle size={13} />{t.ai.askTitle}</button>
        <button class="linkbtn" onClick={onShowSent}>{t.ai.whatsSent}</button>
      </div>
    </section>
  );
}

export type AskResult = { quick?: QuickAnswer; answer?: string; ai: boolean; error?: string };

export function AskSheet({ onAsk, quick, onClose }: {
  onAsk: (q: string) => Promise<AskResult | null>; quick: (id: QuickId) => QuickAnswer; onClose: () => void;
}) {
  useEsc(onClose);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [a, setA] = useState<(AskResult & { q: string }) | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const show = (r: AskResult & { q: string }) => { setA(r); setTimeout(() => top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30); };
  const send = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    setBusy(text); setA(null);
    try {
      const r = await onAsk(text);
      if (r) { show({ q: text, ...r }); setQ(''); }
    } finally { setBusy(null); }
  };
  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={t.ai.askTitle}>
        <SheetTop onBack={onClose} />
        <h2 class="title" style={{ fontSize: '30px', display: 'flex', gap: '8px', alignItems: 'center' }}><Sparkle size={22} />{t.ai.askTitle}</h2>
        <div class="chips">
          {QUICK_QUESTIONS.map((s) => (
            <button key={s.id} class="qchip" aria-pressed={a?.quick?.id === s.id} disabled={!!busy} onClick={() => show({ q: s.q, quick: quick(s.id), ai: false })}>{s.q}</button>
          ))}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); send(q); }} style={{ display: 'flex', gap: '8px' }}>
          <input class="input" value={q} maxLength={300} placeholder={t.ai.askPlaceholder} aria-label={t.ai.askTitle}
            onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
          <button class="pill pill-primary" disabled={!!busy || !q.trim()}>{t.ai.askBtn}</button>
        </form>
        <div ref={top} />
        {busy && <div class="answer"><p class="sub" style={{ fontWeight: 700 }}>{busy}</p><span class="dots" aria-label={t.ai.working}><i /><i /><i /></span><p class="small">{t.ai.thinking}</p></div>}
        {a && (
          <div class="answer" role="status">
            <p class="sub" style={{ fontWeight: 700 }}>{a.q}</p>
            {a.quick ? <QuickView qa={a.quick} /> : <p class="qa-main">{a.answer}</p>}
            {a.quick ? <span class="ai-label off">{t.ai.fromCode}</span>
              : a.ai ? <span class="ai-label"><Sparkle size={12} />{t.ai.byAi}</span>
              : a.error && <span class="ai-label off">{t.ai.errors[a.error] ?? ''}</span>}
          </div>
        )}
        <p class="disclaimer">{t.ai.askSub}</p>
      </div>
    </div>
  );
}

function QuickView({ qa }: { qa: QuickAnswer }) {
  return (
    <>
      <p class="qa-main">{qa.answer}</p>
      {qa.visual && <QuickVisual v={qa.visual} />}
      {qa.sections.map((s) => (
        <div key={s.label} class="qa-sec">
          <p class="qa-l">{s.label}</p>
          <p class="qa-t">{s.text}</p>
        </div>
      ))}
    </>
  );
}

function QuickVisual({ v }: { v: Visual }) {
  if (v.kind === 'window') {
    const end = addDays(v.to, 3);
    const total = Math.max(1, diffDays(v.today, end));
    const pos = (d: ISODate) => `${Math.min(100, Math.max(0, (diffDays(v.today, d) / total) * 100))}%`;
    return (
      <div class="qa-win" role="img" aria-label={`${fmtRange(v.from, v.to)}`}>
        <div class="qa-track">
          <span class="qa-range" style={{ left: pos(v.from), width: `calc(${pos(addDays(v.to, 1))} - ${pos(v.from)})` }} />
          {v.likely && <span class="qa-dot" style={{ left: pos(v.likely) }} />}
          <span class="qa-now" style={{ left: '0%' }} />
        </div>
        <div class="qa-ticks"><span>{t.forecast.todayL}</span><span>{fmtRange(v.from, v.to)}</span></div>
      </div>
    );
  }
  if (v.kind === 'ranges') {
    return (
      <div class="qa-ranges">
        {v.items.map((i) => (
          <div key={i.from + i.tone} class="qa-rg"><i class={`k-${i.tone}`} /><strong>{i.when}</strong><span>{i.what}</span></div>
        ))}
      </div>
    );
  }
  return (
    <div class="fbars">
      {v.items.map((b) => (
        <div key={b.label} class="bar-row">
          <span class="bar-l">{b.label}</span>
          <span class="bar-t"><i style={{ width: `${Math.max(4, Math.round(b.score * 100))}%` }} /></span>
          <span class="bar-v">{b.times === 1 ? 'rated once' : `rated ${b.times}×`}</span>
        </div>
      ))}
    </div>
  );
}

export function SentSheet({ facts, onClose }: { facts: Fact[]; onClose: () => void }) {
  useEsc(onClose);
  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={t.ai.sentTitle}>
        <SheetTop onBack={onClose} />
        <h2 class="title" style={{ fontSize: '30px' }}>{t.ai.sentTitle}</h2>
        <p class="small">{t.ai.sentSub}</p>
        <pre class="sent">{facts.map((f) => `${f.id}: ${f.text}`).join('\n')}</pre>
        <details>
          <summary class="h2" style={{ cursor: 'pointer' }}>{t.ai.sentRules}</summary>
          <pre class="sent">{SYSTEM}</pre>
        </details>
        <button class="pill pill-primary" style={{ alignSelf: 'flex-start' }} onClick={onClose}>{t.log.done}</button>
      </div>
    </div>
  );
}
