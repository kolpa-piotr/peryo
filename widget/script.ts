/**
 * Peryo widget for Scriptable (phase 7). Bundled with the shared code into public/w/peryo-widget.js and
 * loaded by a short loader script she pastes into Scriptable once.
 *
 * - Reads the encrypted summary from the sync server, opens it with the widget key kept in Scriptable's
 *   Keychain, and works out today's numbers itself (so a late refresh is still right).
 * - Draws home-screen and lock-screen widgets with neutral words only.
 * - Schedules the next 7 days of local reminders (neutral text, never medication).
 */
import { dayDiff, inWords, shortWords, localISO, openWidget, parseWidgetCode, plan, view, widgetId, type WidgetBlob, type WidgetView } from '../src/widget/shared';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const config: any, args: any, Keychain: any, Request: any, ListWidget: any, Color: any, Font: any, Script: any,
  Alert: any, Notification: any, FileManager: any, DrawContext: any, Size: any, Path: any, Point: any, Rect: any, Safari: any, WebView: any;

const KEY = 'peryo.code';
const NEWS = 'peryo.news';
const CACHE = 'peryo-widget-cache.txt';

// Pink cards with ink type, in light and dark mode alike (design v3.1 pink + ink)
const PINK = new Color('#FF8AD0');
const INK = new Color('#1B1A19');
const SOFT = new Color('#1B1A19', 0.62); // secondary text on pink
const BAR_OFF = new Color('#FFFFFF', 0.55); // the other days
const WHITE = new Color('#FFFFFF');

async function askForCode(): Promise<string | null> {
  const a = new Alert();
  a.title = 'Peryo widget';
  a.message = 'Paste the widget code from Peryo → You → Widget. It stays on this device.';
  a.addTextField('PERYOW1|…');
  a.addAction('Save');
  a.addCancelAction('Cancel');
  const i = await a.present();
  if (i === -1) return null;
  const code = String(a.textFieldValue(0) ?? '').trim();
  if (!parseWidgetCode(code)) {
    const e = new Alert();
    e.title = 'That code doesn’t look right';
    e.message = 'Copy it again from Peryo → You → Widget.';
    e.addAction('OK');
    await e.present();
    return null;
  }
  Keychain.set(KEY, code);
  return code;
}

async function load(code: string): Promise<{ blob: WidgetBlob | null; stale: boolean }> {
  const c = parseWidgetCode(code)!;
  const fm = FileManager.local();
  const path = fm.joinPath(fm.cacheDirectory(), CACHE);
  let sealed: string | null = null;
  let stale = false;
  try {
    const r = new Request(`${c.server}/v1/w/${widgetId(c.key)}`);
    r.timeoutInterval = 8;
    const j = await r.loadJSON();
    if (r.response?.statusCode === 200 && typeof j?.blob === 'string') {
      sealed = j.blob;
      fm.writeString(path, sealed); // still ciphertext
    }
  } catch { /* offline */ }
  if (!sealed && fm.fileExists(path)) { sealed = fm.readString(path); stale = true; }
  return { blob: sealed ? openWidget(sealed, c.key) : null, stale };
}

async function scheduleReminders(b: WidgetBlob | null): Promise<number> {
  const pending: any[] = await Notification.allPending();
  const ours = pending.filter((n) => n.threadIdentifier === 'peryo').map((n) => n.identifier);
  if (ours.length) Notification.removePending(ours);
  const list = plan(b, new Date(), Keychain.contains(NEWS) ? Keychain.get(NEWS) : undefined);
  for (const r of list) {
    const n = new Notification();
    n.identifier = r.id;
    n.threadIdentifier = 'peryo';
    n.title = r.title;
    n.openURL = glanceURL();
    n.setTriggerDate(r.at);
    await n.schedule();
  }
  if (b?.news && list.some((r) => r.id.startsWith('peryo-news'))) Keychain.set(NEWS, b.news.id);
  return list.length;
}

/** Tapping the widget or a reminder runs this script in Scriptable and shows "Today at a glance".
 *  (iOS doesn't let anything open a home-screen web app, and Safari has none of her data.) */
function glanceURL(): string {
  let name = 'Peryo';
  try { name = Script.name() || name; } catch { /* tests */ }
  return `scriptable:///run/${encodeURIComponent(name)}?glance=1`;
}

const esc = (x: string) => x.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c]);

/** HTML for the in-Scriptable glance view: plain words are fine here, it's inside her own app. */
export function glanceHTML(v: WidgetView, b: WidgetBlob | null, today: string): string {
  const head = v.cycleDay ? `Day ${v.cycleDay}` : 'Peryo';
  const next = v.daysToNext === undefined ? '' : v.daysToNext <= 0 ? 'Period could start any day' : `Next period ${inWords(v.daysToNext)}`;
  let egg = '';
  if (b?.egg) {
    const n = dayDiff(today, b.egg);
    if (n >= -1 && n <= 10) egg = n > 1 ? `Egg release likely in ~${n} days` : n === 1 ? 'Egg release likely tomorrow' : n === 0 ? 'Egg release likely today' : 'Egg likely travelling today';
  }
  const prep = (b?.prep ?? []).map((c) => `
    <section class="card"><div class="top"><b>Get ready</b><span>${esc(c.when)}</span></div>
      <h2>${esc(c.title)}</h2>
      ${c.ai ? `<p class="ai">✦ ${esc(c.ai)}</p>` : ''}
      <ul>${c.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></section>`).join('');
  const checked = b?.checkIns.includes(today);
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:light dark}
body{margin:0;font:17px/1.45 -apple-system,system-ui,sans-serif;background:#faf7f2;color:#1b1a19;padding:18px 18px 40px}
@media(prefers-color-scheme:dark){body{background:#1b1a19;color:#f5f1ea}.card{background:#2a2826!important}li::before{background:#ff8ad0!important}}
.hero{background:#ff8ad0;color:#1b1a19;border-radius:34px 42px 30px 44px/42px 30px 44px 34px;padding:20px 22px;position:relative;overflow:hidden}
.hero::after{content:'';position:absolute;right:-30px;top:-36px;width:120px;height:110px;border-radius:58% 42% 63% 37%/45% 58% 42% 55%;background:rgba(255,255,255,.3)}
.hero h1{margin:0;font-size:44px;line-height:1;font-weight:900;letter-spacing:-1px}
.hero p{margin:6px 0 0;font-weight:700}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0}
.chip{border-radius:999px;padding:7px 12px;font-size:14px;font-weight:800;background:#e7edf6;color:#1b1a19}
.chip.ok{background:#2f6b57;color:#fff}
.card{background:#f0ebe4;border-radius:30px 38px 32px 42px/38px 30px 42px 32px;padding:16px 18px;margin:12px 0}
.top{display:flex;justify-content:space-between;font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:#c2257e}
.top span{color:inherit;opacity:.8}
h2{margin:6px 0 8px;font-size:22px;line-height:1.15}
.ai{font-weight:700;margin:0 0 8px}
ul{margin:0;padding:0;list-style:none}li{position:relative;padding-left:20px;margin:8px 0;font-weight:600}
li::before{content:'';position:absolute;left:0;top:.55em;width:9px;height:9px;border-radius:55% 45% 50% 50%;background:#c2257e}
.foot{margin-top:18px;font-size:14px;opacity:.7}
</style></head><body>
<div class="hero"><h1>${esc(head)}</h1>${next ? `<p>${esc(next)}</p>` : ''}</div>
<div class="chips">${egg ? `<span class="chip">${esc(egg)}</span>` : ''}<span class="chip ${checked ? 'ok' : ''}">${checked ? '✓ Checked in today' : 'Not checked in yet today'}</span></div>
${prep || (b ? '' : '<p>Open Peryo once with sync on so the widget gets your data.</p>')}
<p class="foot">To log or check in, open Peryo from your home screen. This view is read-only.</p>
</body></html>`;
}

async function showGlance(v: WidgetView, b: WidgetBlob | null, today: string): Promise<void> {
  const wv = new WebView();
  await wv.loadHTML(glanceHTML(v, b, today));
  await wv.present(false);
}

/* ── drawing ── */
function ring(v: WidgetView, size: number, width: number): any {
  const ctx = new DrawContext();
  ctx.size = new Size(size, size);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const r = (size - width) / 2, c = size / 2;
  const arc = (from: number, to: number) => {
    const p = new Path();
    const steps = Math.max(2, Math.ceil((to - from) * 60));
    for (let i = 0; i <= steps; i++) {
      const a = -Math.PI / 2 + (from + ((to - from) * i) / steps) * 2 * Math.PI;
      const pt = new Point(c + r * Math.cos(a), c + r * Math.sin(a));
      if (i === 0) p.move(pt); else p.addLine(pt);
    }
    return p;
  };
  ctx.setLineWidth(width);
  ctx.setStrokeColor(new Color('#FFFFFF', 0.25));
  ctx.addPath(arc(0, 1)); ctx.strokePath();
  ctx.setStrokeColor(Color.white());
  ctx.addPath(arc(0, Math.max(0.02, v.progress))); ctx.strokePath();
  return ctx.getImage();
}

/** One bar per cycle day: bleeding days dark, today a taller dark bar, the rest soft white. */
function bars(parent: any, v: WidgetView, width: number, height: number) {
  const n = v.bars.length;
  if (!n) return;
  const gap = n > 32 ? 3 : 4;
  const w = Math.max(3, (width - gap * (n - 1)) / n); // fill the row exactly
  const row = parent.addStack();
  row.spacing = gap;
  row.bottomAlignContent();
  for (const b of v.bars) {
    const bar = row.addStack();
    bar.size = new Size(w, b.today ? height : Math.round(height * 0.72));
    bar.cornerRadius = w / 2;
    bar.backgroundColor = b.today || b.period ? INK : BAR_OFF;
  }
}

function build(v: WidgetView, b: WidgetBlob | null, family: string, hasCode: boolean, stale: boolean): any {
  const w = new ListWidget();
  w.url = glanceURL();
  w.refreshAfterDate = new Date(Date.now() + 15 * 60_000);
  const day = v.cycleDay ? `Day ${v.cycleDay}` : 'Peryo';
  const when = v.cycleDay ? inWords(v.daysToNext) : !hasCode ? 'Tap to set up' : b?.paused ? '' : 'Open Peryo';

  // Lock screen: iOS tints these itself
  if (family === 'accessoryInline') { w.addText(v.cycleDay ? `${day} · ${shortWords(v.daysToNext)}` : 'Peryo'); return w; }
  if (family === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true;
    if (v.cycleDay) w.backgroundImage = ring(v, 120, 10);
    w.addSpacer();
    const t = w.addText(v.cycleDay ? String(v.cycleDay) : '·');
    t.font = Font.boldRoundedSystemFont(20); t.centerAlignText();
    w.addSpacer();
    return w;
  }
  if (family === 'accessoryRectangular') {
    const top = w.addStack(); top.centerAlignContent();
    const t = top.addText(day); t.font = Font.heavyRoundedSystemFont(17);
    top.addSpacer();
    const u = top.addText(v.cycleDay ? shortWords(v.daysToNext) : when); u.font = Font.semiboldRoundedSystemFont(12);
    if (v.cycleDay) { w.addSpacer(5); barsTinted(w, v, 150, 16); }
    return w;
  }

  // Home screen: pink card, ink type
  w.backgroundColor = PINK;
  w.setPadding(16, 16, 16, 16);

  if (family === 'small') {
    const dot = w.addStack(); dot.size = new Size(14, 14); dot.cornerRadius = 7; dot.backgroundColor = WHITE;
    w.addSpacer();
    const big = w.addText(day);
    big.font = Font.heavyRoundedSystemFont(34); big.textColor = INK; big.minimumScaleFactor = 0.6; big.lineLimit = 1;
    if (when) {
      const sub = w.addText(v.cycleDay ? `next ${when}` : when);
      sub.font = Font.boldRoundedSystemFont(14); sub.textColor = INK; sub.lineLimit = 1; sub.minimumScaleFactor = 0.8;
    }
    if (stale) { const s = w.addText('· offline'); s.font = Font.systemFont(10); s.textColor = SOFT; }
    return w;
  }

  // medium (and large): "Day 16 ……… ~14 days", then one bar per cycle day
  const top = w.addStack();
  top.centerAlignContent();
  const big = top.addText(day);
  big.font = Font.heavyRoundedSystemFont(30); big.textColor = INK; big.lineLimit = 1;
  top.addSpacer();
  const right = top.addText(v.cycleDay ? shortWords(v.daysToNext) : when);
  right.font = Font.boldRoundedSystemFont(15); right.textColor = INK;
  w.addSpacer();
  if (v.cycleDay) bars(w, v, 290, 34);
  return w;
}

/** Lock-screen version of the bars: iOS tints them, so contrast comes from opacity only. */
function barsTinted(parent: any, v: WidgetView, width: number, height: number) {
  const n = v.bars.length;
  const gap = 2;
  const w = Math.max(2, Math.floor((width - gap * (n - 1)) / n));
  const row = parent.addStack();
  row.spacing = gap;
  row.bottomAlignContent();
  for (const b of v.bars) {
    const bar = row.addStack();
    bar.size = new Size(w, b.today ? height : Math.round(height * 0.7));
    bar.cornerRadius = w / 2;
    bar.backgroundColor = new Color('#FFFFFF', b.today || b.period ? 1 : 0.35);
  }
}

async function main(): Promise<void> {
  let code: string | null = Keychain.contains(KEY) ? Keychain.get(KEY) : null;
  if (!code && config.runsInApp) code = await askForCode();

  const { blob, stale } = code ? await load(code) : { blob: null, stale: false };
  const today = localISO(new Date());
  const v = view(blob, today);
  let scheduled = 0;
  try { if (blob) scheduled = await scheduleReminders(blob); } catch { /* notifications not allowed yet */ }

  if (config.runsInWidget) {
    Script.setWidget(build(v, blob, config.widgetFamily ?? 'small', !!code, stale));
    Script.complete();
    return;
  }

  // Tapped the widget or a reminder: show today at a glance
  if (args?.queryParameters?.glance) {
    await showGlance(v, blob, today);
    Script.complete();
    return;
  }

  // Run inside Scriptable by hand: a small menu
  const a = new Alert();
  a.title = 'Peryo widget';
  a.message = !code ? 'No code saved yet.'
    : !blob ? 'Couldn’t read your data. Check the code, or open Peryo once so it uploads.'
    : `${v.cycleDay ? `Day ${v.cycleDay} · ${inWords(v.daysToNext)}` : 'Ready'}${scheduled ? ` · ${scheduled} reminders set` : ''}.\nAdd it from your home screen: long-press → + → Scriptable → choose this script.`;
  a.addAction('Preview small');
  a.addAction('Preview medium');
  a.addAction(code ? 'Change code' : 'Enter code');
  a.addAction('Send a test reminder');
  a.addAction('Show today');
  a.addCancelAction('Done');
  const i = await a.present();
  if (i === 0) await build(v, blob, 'small', !!code, stale).presentSmall();
  if (i === 1) await build(v, blob, 'medium', !!code, stale).presentMedium();
  if (i === 2) { Keychain.contains(KEY) && Keychain.remove(KEY); await askForCode(); }
  if (i === 3) {
    const n = new Notification();
    n.identifier = 'peryo-test'; n.threadIdentifier = 'peryo-test';
    n.title = 'Peryo test'; n.body = 'Reminders work. Lock your phone — this arrives in 10 seconds.';
    n.setTriggerDate(new Date(Date.now() + 10_000));
    await n.schedule();
  }
  if (i === 4) await showGlance(v, blob, today);
  Script.complete();
}

(globalThis as any).PERYO_WIDGET = main;
