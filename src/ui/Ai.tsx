/** AI overview, Ask Peryo and "See what's sent" (phase 6). */
import { useEffect, useState } from 'preact/hooks';
import type { AnalysisBody, Insight } from '../data/types';
import type { Fact } from '../ai/facts';
import { SYSTEM } from '../ai/prompt';
import { t } from '../strings';

export function AiLabel({ when }: { when?: number }) {
  const ago = when ? Math.floor((Date.now() - when) / 86_400_000) : 0;
  const w = !when ? '' : ago <= 0 ? 'today' : ago === 1 ? 'yesterday' : `${ago} days ago`;
  return <span class="ai-label"><i aria-hidden="true" />{t.ai.byAi}{w ? ` · ${w}` : ''}</span>;
}

export function AiOverview({ insight, fallback, aiOn, busy, error, onRefresh, onShowSent }: {
  insight?: Insight; fallback: AnalysisBody; aiOn: boolean; busy: boolean; error?: string;
  onRefresh: () => void; onShowSent: () => void;
}) {
  const b = (insight?.body as AnalysisBody | undefined) ?? fallback;
  const isAi = insight?.source === 'ai';
  return (
    <section class="card ai-card" aria-busy={busy}>
      <span class="lbl-small">{t.ai.title}</span>
      <h2 class="title" style={{ fontSize: '28px', lineHeight: 1.1 }}>{b.headline}</h2>
      <p style={{ fontSize: '17px', fontWeight: 600, lineHeight: 1.45 }}>{b.summary}</p>
      {b.points.length > 0 && (
        <ul class="ai-points">{b.points.map((x, i) => <li key={i}>{x.text}</li>)}</ul>
      )}
      <div class="card-soft">
        <span class="lbl-small">{t.ai.whatsComing}</span>
        <p style={{ fontSize: '16px', fontWeight: 600, lineHeight: 1.45 }}>{b.forecast}</p>
      </div>
      {b.tryThis.length > 0 && (
        <div class="card-soft" style={{ background: 'var(--blue-softer)' }}>
          <span class="lbl-small">{t.ai.tryThis}</span>
          <ul class="ai-points">{b.tryThis.map((x, i) => <li key={i}>{x.text}</li>)}</ul>
        </div>
      )}
      {isAi ? <AiLabel when={insight?.createdAt} /> : <span class="ai-label off">{aiOn ? t.ai.byAppFailed : t.ai.byApp}</span>}
      {error && (error === 'limit' || error === 'not_paired') && <p class="small" role="status">{t.ai.errors[error]}</p>}
      {!aiOn && <p class="small">{t.ai.needSync}</p>}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {aiOn && <button class="pill" disabled={busy} onClick={onRefresh}>{busy ? t.ai.working : t.ai.refresh}</button>}
        <button class="pill" onClick={onShowSent}>{t.ai.whatsSent}</button>
      </div>
    </section>
  );
}

export function AskPeryo({ onAsk }: { onAsk: (q: string) => Promise<{ answer: string; ai: boolean; error?: string } | null> }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [a, setA] = useState<{ q: string; answer: string; ai: boolean; error?: string } | null>(null);
  const submit = async (e: Event) => {
    e.preventDefault();
    const question = q.trim();
    if (!question || busy) return;
    setBusy(true);
    try {
      const r = await onAsk(question);
      if (r) { setA({ q: question, ...r }); setQ(''); }
    } finally { setBusy(false); }
  };
  return (
    <section class="card">
      <h2 class="h2">{t.ai.askTitle}</h2>
      <form onSubmit={submit} style={{ display: 'flex', gap: '8px' }}>
        <input class="input" value={q} maxLength={300} placeholder={t.ai.askPlaceholder} aria-label={t.ai.askTitle}
          onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <button class="pill pill-primary" disabled={busy || !q.trim()}>{busy ? '…' : t.ai.askBtn}</button>
      </form>
      {a && (
        <div class="card-soft" role="status">
          <p class="sub" style={{ fontWeight: 700 }}>{a.q}</p>
          <p style={{ fontSize: '16px', fontWeight: 600, lineHeight: 1.45 }}>{a.answer}</p>
          {a.ai ? <AiLabel /> : a.error && <span class="ai-label off">{t.ai.errors[a.error] ?? a.error}</span>}
        </div>
      )}
      <p class="small">{t.ai.askSub}</p>
    </section>
  );
}

export function SentSheet({ facts, onClose }: { facts: Fact[]; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={t.ai.sentTitle}>
        <span class="grabber" aria-hidden="true" />
        <h2 class="title" style={{ fontSize: '30px' }}>{t.ai.sentTitle}</h2>
        <p class="small">{t.ai.sentSub}</p>
        <h3 class="h2">{t.ai.sentFacts}</h3>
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
