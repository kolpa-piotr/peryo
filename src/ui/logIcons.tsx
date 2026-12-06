/**
 * Hand-drawn style icons for logging, each sitting on a soft organic blob. They change with what she logged:
 * the drop fills with her flow, the bolt shows her pain level, the test strip shows one or two lines, etc.
 */
import type { DayLog, Flow, SexLog } from '../data/types';

export type TileKey = 'period' | 'pain' | 'painkiller' | 'sex' | 'checkIn' | 'test' | 'note';

const BLOBS = [
  'M17 2.5C25.5 2 31 8.5 30.5 17C30 25 23.5 30.5 15.5 30C7.5 29.5 1.8 23.5 2.2 15.5C2.6 7.8 9 3 17 2.5Z',
  'M15 2.2C23 1.5 30.6 6.5 30 15.5C29.4 24.5 23 30.8 14.5 30.2C6.5 29.6 1.5 22.8 2.4 14.8C3.2 7.6 8 2.8 15 2.2Z',
  'M16.5 2C24.8 2.8 30.8 9 29.8 17.5C28.8 25.6 21.8 30.8 14 29.8C6.6 28.8 1.6 22 2.6 14.2C3.6 6.8 9.4 1.4 16.5 2Z',
];

// fixed colours, so the icons read the same in light and dark mode
const FILL: Record<TileKey, string> = {
  period: '#ff8ad0', pain: '#c2257e', painkiller: '#93a9c6', sex: '#f4a6c6',
  checkIn: '#2f6b57', test: '#c9d6e8', note: '#e8e0d6',
};
const INK: Record<TileKey, string> = {
  period: '#1b1a19', pain: '#fff', painkiller: '#1b1a19', sex: '#1b1a19', checkIn: '#fff', test: '#1b1a19', note: '#1b1a19',
};

const FLOW_FILL: Record<Flow, number> = { none: 0, spotting: 0.15, light: 0.35, medium: 0.65, heavy: 1 };

export function LogIcon({ k, day, sex, size = 44 }: { k: TileKey; day?: DayLog; sex?: SexLog[]; size?: number }) {
  const blob = BLOBS[(k.length + k.charCodeAt(0)) % BLOBS.length];
  const ink = INK[k];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" class="logicon">
      <path d={blob} fill={FILL[k]} />
      <g fill="none" stroke={ink} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">{glyph(k, ink, day, sex)}</g>
    </svg>
  );
}

function glyph(k: TileKey, ink: string, day?: DayLog, sex?: SexLog[]) {
  switch (k) {
    case 'period': {
      const f = day?.flow ? FLOW_FILL[day.flow] : 0;
      const top = 8, bottom = 24.5, y = bottom - (bottom - top) * f;
      const drop = 'M16 8c3.2 4.6 5.6 7.9 5.6 11a5.6 5.6 0 0 1-11.2 0c0-3.1 2.4-6.4 5.6-11z';
      return (
        <>
          <clipPath id="dropclip"><path d={drop} /></clipPath>
          {f > 0 && <rect x="9" y={y} width="14" height={bottom - y + 1} fill={ink} stroke="none" clip-path="url(#dropclip)" opacity="0.9" />}
          <path d={drop} />
        </>
      );
    }
    case 'pain': {
      const lvl = day?.cramps ?? 0;
      return (
        <>
          <path d="M17.5 7.5l-5.2 8.6h4.2l-2.2 8.4 6.4-10.4h-4.3l2.6-6.6z" fill={lvl ? ink : 'none'} />
          {lvl >= 7 && <path d="M8.5 11.5c-1.2 1.4-1.2 3.1 0 4.5M23.5 16c1.2 1.4 1.2 3.1 0 4.5" />}
        </>
      );
    }
    case 'painkiller':
      return (
        <>
          <rect x="7.5" y="12.5" width="17" height="7.5" rx="3.75" transform="rotate(-35 16 16.25)" />
          <path d="M13.85 13.2l4.3 6.1" />
        </>
      );
    case 'sex': {
      const n = sex?.length ?? 0;
      return (
        <>
          <path d="M16 23.5s-7-4.3-7-9.2a3.9 3.9 0 0 1 7-2.3 3.9 3.9 0 0 1 7 2.3c0 4.9-7 9.2-7 9.2z" fill={n ? ink : 'none'} />
          {n > 1 && <path d="M22.5 8.5c.8-.9 2.4-.6 2.6.7.2 1.2-1.4 2.3-2.6 3-1.2-.7-2.8-1.8-2.6-3 .2-1.3 1.8-1.6 2.6-.7z" fill={ink} stroke="none" />}
        </>
      );
    }
    case 'checkIn': {
      const done = !!day?.checkInDone;
      return done
        ? <><circle cx="16" cy="16" r="7.5" /><path d="M12.6 16.2l2.4 2.4 4.6-5" /></>
        : <><circle cx="16" cy="16" r="7.5" /><path d="M13 17.8c1.6 1.6 4.4 1.6 6 0" /><path d="M13.3 13.6h.01M18.7 13.6h.01" stroke-width="2.4" /></>;
    }
    case 'test': {
      const pos = day?.lhTest === 'positive' || day?.pregnancyTest === 'positive';
      const any = !!(day?.lhTest || day?.pregnancyTest);
      return (
        <>
          <rect x="12" y="5.5" width="8" height="21" rx="3" transform="rotate(20 16 16)" />
          <g transform="rotate(20 16 16)">
            <rect x="14" y="11" width="4" height="7" rx="1" />
            {any && <path d="M14.8 13h2.4" stroke-width="1.4" />}
            {pos && <path d="M14.8 16h2.4" stroke-width="1.4" />}
          </g>
        </>
      );
    }
    case 'note':
      return (
        <>
          <path d="M10 8.5h9l3.5 3.5v11.5H10z" />
          <path d="M13 15h6.5M13 18.5h5" />
          {day?.note && <path d="M13 21.8h3.5" />}
        </>
      );
  }
}

/** Small marks for calendar cells and the 2-week strip: the egg on release day, the travelling egg the day after. */
export function EggMark({ wander = false, size = 16 }: { wander?: boolean; size?: number }) {
  return (
    <svg class="eggmk" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      {wander && <path d="M1.5 6.5h3.5M1 9.5h4" stroke="#7f97b8" stroke-width="1.4" stroke-linecap="round" />}
      <path d={wander
        ? 'M11 3.2c2.3 0 3.8 2.3 3.8 4.9 0 2.6-1.7 4.6-3.8 4.6S7.2 10.7 7.2 8.1c0-2.6 1.5-4.9 3.8-4.9z'
        : 'M8 2c2.6 0 4.4 2.8 4.4 5.8 0 3.1-2 5.4-4.4 5.4S3.6 10.9 3.6 7.8C3.6 4.8 5.4 2 8 2z'}
        fill="#fff" stroke="#7f97b8" stroke-width="1.5" />
      <circle cx={wander ? 11 : 8} cy={wander ? 8.6 : 8.3} r="1.6" fill="#7f97b8" />
    </svg>
  );
}
