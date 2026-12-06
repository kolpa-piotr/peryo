/** "Get ready" cards on Today: advice ahead of the period and of egg release, from her logs + general guidance. */
import { useState } from 'preact/hooks';
import type { Insight, TipBody } from '../data/types';
import type { PrepCard, PrepIcon } from '../engine/prep';
import { t } from '../strings';
import { EggMark } from './logIcons';

const SHOWN = 3;

export function PrepCards({ cards, ai }: { cards: PrepCard[]; ai: (key: string) => Insight | undefined }) {
  if (!cards.length) return null;
  return <>{cards.map((c) => <Card key={c.key} c={c} line={ai(c.key)} />)}</>;
}

function Card({ c, line }: { c: PrepCard; line?: Insight }) {
  const [all, setAll] = useState(false);
  const items = all ? c.items : c.items.slice(0, SHOWN);
  const ai = (line?.body as TipBody | undefined)?.text;
  return (
    <section class={`prep prep-${c.kind}`} aria-label={c.title}>
      <span class="prep-blob" aria-hidden="true" />
      <div class="prep-top">
        <span class="prep-k">{c.kind === 'egg' ? <EggMark size={18} /> : <PrepGlyph i="drop" />}{t.prep.kind[c.kind]}</span>
        <span class="prep-when">{c.when}</span>
      </div>
      <h2 class="prep-h">{c.title}</h2>
      {ai && <p class="prep-ai"><span aria-hidden="true">✦</span>{ai}</p>}
      <ul class="prep-list">
        {items.map((it) => (
          <li key={it.text} class={it.yours ? 'yours' : ''}>
            <span class="prep-ic"><PrepGlyph i={it.icon} /></span>
            <span>{it.text}{it.yours && <em class="prep-y">{t.prep.yours}</em>}</span>
          </li>
        ))}
      </ul>
      {c.items.length > SHOWN && (
        <button class="linkbtn" onClick={() => setAll(!all)}>{all ? t.prep.less : t.prep.more(c.items.length - SHOWN)}</button>
      )}
    </section>
  );
}

const P: Record<PrepIcon, string> = {
  bag: 'M6 9h12l-1 10H7zM9 9V7a3 3 0 0 1 6 0v2',
  heat: 'M8 18c-1.5-2 1.5-4 0-6s1.5-4 0-6M12 18c-1.5-2 1.5-4 0-6s1.5-4 0-6M16 18c-1.5-2 1.5-4 0-6s1.5-4 0-6',
  pill: 'M7.5 16.5l9-9a3.2 3.2 0 0 0-4.5-4.5l-9 9a3.2 3.2 0 0 0 4.5 4.5zM8 8l4.5 4.5',
  calendar: 'M5 7h14v12H5zM5 11h14M9 5v4M15 5v4',
  mood: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM9 15c1.6-1.2 4.4-1.2 6 0M9.5 10h.01M14.5 10h.01',
  leaf: 'M5 19c0-8 5-13 14-14-1 9-6 14-14 14zM5 19l7-7',
  drop: 'M12 4c3 4.3 5.2 7.4 5.2 10.2a5.2 5.2 0 0 1-10.4 0C6.8 11.4 9 8.3 12 4z',
  egg: 'M12 4c3 0 5 3.4 5 7.2 0 3.6-2.3 6.3-5 6.3s-5-2.7-5-6.3C7 7.4 9 4 12 4z',
  twinge: 'M6 13l3-4 3 6 3-7 3 5',
  shield: 'M12 4l7 3v5c0 4-3 7-7 8-4-1-7-4-7-8V7z',
  alert: 'M12 4l9 16H3zM12 10v4M12 17h.01',
};

export function PrepGlyph({ i }: { i: PrepIcon }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={P[i]} />
    </svg>
  );
}
