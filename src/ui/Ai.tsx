/** AI bits (phase 6): one short line on top of the visuals, Ask Peryo sheet, "See what's sent". Never blocks the UI. */
import { useEffect, useState } from 'preact/hooks';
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
export function BriefCard({ insight, fallback, onAsk, onShowSent, aiOn }: {
  insight?: Insight; fallback: BriefBody; onAsk: () => void; onShowSent: () => void; aiOn: boolean;
}) {
  const b = (insight?.body as BriefBody | undefined) ?? fallback;
  const isAi = insight?.source === 'ai';
  return (
    <section class="brief">
      <span class="brief-top"><Sparkle size={14} />{isAi ? t.ai.byAi : t.ai.title}</span>
      <h2 class="brief-h">{b.headline}</h2>
      <p class="brief-t">{b.text}</p>
      <div class="brief-actions">
        {aiOn && <button class="pill pill-sm" onClick={onAsk}><Sparkle size={13} />{t.ai.askTitle}</button>}
        <button class="linkbtn" onClick={onShowSent}>{t.ai.whatsSent}</button>
      </div>
    </section>
  );
}

const SUGGESTED = [
  'When is my next period?',
  'Which days this month will be tough?',
  'What usually helps my cramps?',
  'Why do I feel low before my period?',
];

export function AskSheet({ onAsk, onClose }: { onAsk: (q: string) => Promise<{ answer: string; ai: boolean; error?: string } | null>; onClose: () => void }) {
  useEsc(onClose);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [a, setA] = useState<{ q: string; answer: string; ai: boolean; error?: string } | null>(null);
  const send = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    setBusy(text); setA(null);
    try {
      const r = await onAsk(text);
      if (r) { setA({ q: text, ...r }); setQ(''); }
    } finally { setBusy(null); }
  };
  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={t.ai.askTitle}>
        <span class="grabber" aria-hidden="true" />
        <h2 class="title" style={{ fontSize: '30px', display: 'flex', gap: '8px', alignItems: 'center' }}><Sparkle size={22} />{t.ai.askTitle}</h2>
        <div class="chips">
          {SUGGESTED.map((s) => <button key={s} class="qchip" disabled={!!busy} onClick={() => send(s)}>{s}</button>)}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); send(q); }} style={{ display: 'flex', gap: '8px' }}>
          <input class="input" value={q} maxLength={300} placeholder={t.ai.askPlaceholder} aria-label={t.ai.askTitle}
            onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
          <button class="pill pill-primary" disabled={!!busy || !q.trim()}>{t.ai.askBtn}</button>
        </form>
        {busy && <div class="answer"><p class="sub" style={{ fontWeight: 700 }}>{busy}</p><span class="dots" aria-label={t.ai.working}><i /><i /><i /></span></div>}
        {a && (
          <div class="answer" role="status">
            <p class="sub" style={{ fontWeight: 700 }}>{a.q}</p>
            <p style={{ fontSize: '17px', fontWeight: 600, lineHeight: 1.4 }}>{a.answer}</p>
            {a.ai ? <span class="ai-label"><Sparkle size={12} />{t.ai.byAi}</span> : a.error && <span class="ai-label off">{t.ai.errors[a.error] ?? ''}</span>}
          </div>
        )}
        <p class="disclaimer">{t.ai.askSub}</p>
      </div>
    </div>
  );
}

export function SentSheet({ facts, onClose }: { facts: Fact[]; onClose: () => void }) {
  useEsc(onClose);
  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={t.ai.sentTitle}>
        <span class="grabber" aria-hidden="true" />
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
