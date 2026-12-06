/** You → Widget & reminders (phase 7): turn on, 4 setup steps, reminder switches. */
import { useState } from 'preact/hooks';
import type { Store } from '../data/store';
import type { Settings, WidgetSettings } from '../data/types';
import { WORKER_URL } from '../data/sync';
import { newWidgetKey, removeWidget } from '../widget/upload';
import { fromB64, widgetCode } from '../widget/shared';
import { t } from '../strings';

export const DEFAULT_WIDGET = (): WidgetSettings => ({ key: newWidgetKey(), checkInTime: '20:00', soon: true, missed: true, news: true });

/** The short script she pastes into Scriptable once; it downloads the real script and keeps a copy for offline. */
export function loaderScript(src: string): string {
  return `// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: pink; icon-glyph: circle;
// Peryo — home-screen widget and reminders. Updates itself from ${new URL(src).host}.
const SRC = '${src}';
const fm = FileManager.local();
const path = fm.joinPath(fm.documentsDirectory(), 'peryo-widget.js');
let code = null;
try {
  const r = new Request(SRC);
  r.timeoutInterval = 10;
  const s = await r.loadString();
  if (r.response.statusCode === 200 && s.startsWith('// PERYO_WIDGET')) { code = s; fm.writeString(path, s); }
} catch (e) {}
if (!code && fm.fileExists(path)) code = fm.readString(path);
if (!code) throw new Error('Peryo widget could not load. Check your connection and run it again.');
new Function(code)();
await PERYO_WIDGET();
`;
}

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export function WidgetSetup({ store, settings, syncOn }: { store: Store; settings: Settings; syncOn: boolean }) {
  const w = settings.widget;
  const [copied, setCopied] = useState<'script' | 'code' | null>(null);
  const save = (next: WidgetSettings | undefined) => store.saveSettings({ ...settings, widget: next });
  const flash = (k: 'script' | 'code') => { setCopied(k); setTimeout(() => setCopied(null), 2500); };
  const src = new URL('w/peryo-widget.js', location.href).href;

  return (
    <section class="card">
      <h2 class="h2">{t.widget.title}</h2>
      {!WORKER_URL || !syncOn ? <p class="small">{t.widget.needSync}</p> : !w ? (
        <>
          <p class="small">{t.widget.intro}</p>
          <button class="pill pill-primary" style={{ alignSelf: 'flex-start' }} onClick={() => save(DEFAULT_WIDGET())}>{t.widget.turnOn}</button>
        </>
      ) : (
        <>
          <ol class="wsteps">
            <li>
              <strong>{t.widget.s1}</strong>
              <a class="pill pill-sm2" href="https://apps.apple.com/app/scriptable/id1405459188" target="_blank" rel="noopener noreferrer">{t.widget.s1btn}</a>
            </li>
            <li>
              <strong>{t.widget.s2}</strong>
              <span class="st-sub">{t.widget.s2sub}</span>
              <button class="pill pill-sm2" onClick={async () => (await copy(loaderScript(src))) && flash('script')}>{copied === 'script' ? t.widget.copied : t.widget.s2btn}</button>
            </li>
            <li>
              <strong>{t.widget.s3}</strong>
              <span class="st-sub">{t.widget.s3sub}</span>
              <button class="pill pill-sm2" onClick={async () => (await copy(widgetCode(WORKER_URL, fromB64(w.key)))) && flash('code')}>{copied === 'code' ? t.widget.copied : t.widget.s3btn}</button>
            </li>
            <li>
              <strong>{t.widget.s4}</strong>
              <span class="st-sub">{t.widget.s4sub}</span>
            </li>
          </ol>
          <p class="small">{t.widget.tapNote}</p>
          <p class="small">{t.widget.ipad}</p>

          <h3 class="h2" style={{ fontSize: '19px', marginTop: '6px' }}>{t.widget.remindersTitle}</h3>
          <p class="small">{t.widget.remindersSub}</p>
          <div>
            <div class="toggle">
              <div><strong>{t.widget.rCheckIn}</strong><div class="sub">“{t.widget.rCheckInText}”</div></div>
              <span style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                {w.checkInTime !== null && (
                  <input class="input timein" type="time" value={w.checkInTime} aria-label={t.widget.rCheckInTime}
                    onChange={(e) => save({ ...w, checkInTime: (e.target as HTMLInputElement).value || '20:00' })} />
                )}
                <button class="switch" role="switch" aria-checked={w.checkInTime !== null} aria-label={t.widget.rCheckIn}
                  onClick={() => save({ ...w, checkInTime: w.checkInTime === null ? '20:00' : null })} />
              </span>
            </div>
            {([['soon', t.widget.rSoon, t.widget.rSoonText], ['missed', t.widget.rMissed, t.widget.rMissedText], ['news', t.widget.rNews, t.widget.rNewsText]] as const).map(([k, label, text]) => (
              <div class="toggle" key={k}>
                <div><strong>{label}</strong><div class="sub">“{text}”</div></div>
                <button class="switch" role="switch" aria-checked={w[k]} aria-label={label} onClick={() => save({ ...w, [k]: !w[k] })} />
              </div>
            ))}
          </div>
          <p class="disclaimer">{t.widget.neutral}</p>
          <button class="pill" style={{ alignSelf: 'flex-start' }} onClick={async () => { await removeWidget(store.keys.dataKey); await save(undefined); }}>{t.widget.turnOff}</button>
        </>
      )}
    </section>
  );
}
