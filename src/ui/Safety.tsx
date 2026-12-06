import { useEffect } from 'preact/hooks';
import { SheetTop } from './controls';
import type { HealthNote } from '../engine/health';
import { t } from '../strings';

/** Fixed copy for a note (never AI). */
export function noteText(n: HealthNote): { title: string; body: string } {
  const c = t.health.notes[n.id] as { title: string; body: (a?: number, b?: number, c?: string) => string };
  const items = (n.items ?? []).map((i) => t.health.moodNames[i] ?? i).join(', ');
  return { title: c.title, body: c.body(n.n ?? 0, n.of ?? 0, items) };
}

export function HealthNoteCard({ note, onOpen }: { note: HealthNote; onOpen: () => void }) {
  const { title } = noteText(note);
  return (
    <button class={`note-card ${note.level}`} onClick={onOpen}>
      <span class="lvl">{t.health.level[note.level]}</span>
      <strong>{title}</strong>
      <span style={{ fontSize: '15px', fontWeight: 700, textDecoration: 'underline' }}>{t.health.readMore}</span>
    </button>
  );
}

/** Sheet with the full fixed note. */
export function NoteSheet({ note, onDismiss, onClose }: { note: HealthNote; onDismiss: () => void; onClose: () => void }) {
  const { title, body } = noteText(note);
  useEsc(onClose);
  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <SheetTop onBack={onClose} />
        <span class="chip" style={{ alignSelf: 'flex-start', background: note.level === 'info' ? 'var(--slate)' : 'var(--deep-pink)', color: note.level === 'info' ? 'var(--ink)' : 'var(--white)' }}>
          {t.health.level[note.level]}
        </span>
        <h2 class="title" style={{ fontSize: '32px' }}>{title}</h2>
        <p style={{ fontSize: '17px', fontWeight: 600, lineHeight: 1.45 }}>{body}</p>
        {note.level !== 'info' && <div class="card-soft"><p class="small">{t.health.doctor}</p></div>}
        <p class="disclaimer">{t.health.notDiagnosis}</p>
        <button class="pill pill-primary" style={{ alignSelf: 'flex-start' }} onClick={onDismiss}>{t.health.gotIt}</button>
      </div>
    </div>
  );
}

/** Full-screen urgent sheet: fixed copy, a call button, no AI. */
export function UrgentSheet({ note, onUnderstood }: { note: HealthNote; onUnderstood: () => void }) {
  const { title, body } = noteText(note);
  return (
    <div class="full berry" role="alertdialog" aria-modal="true" aria-label={title}>
      <div class="full-inner">
        <h1>{title}</h1>
        <p>{body}</p>
        <p style={{ fontSize: '16px', opacity: 0.9 }}>{t.urgent.sub}</p>
        <div class="spacer" />
        <a class="callbtn" href="tel:112">{t.urgent.callNow}</a>
        <button class="ghost" onClick={onUnderstood}>{t.urgent.understood}</button>
      </div>
    </div>
  );
}

/** Crisis screen: fixed copy, verified numbers, no AI, nothing logged about it. */
export function CrisisScreen({ onClose }: { onClose: () => void }) {
  useEsc(onClose);
  return (
    <div class="full forest" role="dialog" aria-modal="true" aria-label={t.crisis.title}>
      <div class="full-inner">
        <SheetTop onBack={onClose} />
        <h1>{t.crisis.title}</h1>
        <p>{t.crisis.lead}</p>
        <a class="callbtn pink" href="tel:112">{t.crisis.call112}<small>{t.crisis.danger}</small></a>
        {t.crisis.lines.map((l) => (
          <a key={l.tel} class="callbtn" href={`tel:${l.tel}`}>{l.label}<small>{l.sub}</small></a>
        ))}
        <p style={{ fontSize: '16px' }}>{t.crisis.chat}</p>
        <p style={{ fontSize: '16px' }}>{t.crisis.trusted}</p>
        <div class="spacer" />
        <button class="ghost" onClick={onClose}>{t.crisis.close}</button>
      </div>
    </div>
  );
}

export function useEsc(fn: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && fn();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
}
