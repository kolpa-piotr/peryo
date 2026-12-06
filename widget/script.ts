/**
 * Peryo widget for Scriptable (phase 7). Bundled with the shared code into public/w/peryo-widget.js and
 * loaded by a short loader script she pastes into Scriptable once.
 *
 * - Reads the encrypted summary from the sync server, opens it with the widget key kept in Scriptable's
 *   Keychain, and works out today's numbers itself (so a late refresh is still right).
 * - Draws home-screen and lock-screen widgets with neutral words only.
 * - Schedules the next 7 days of local reminders (neutral text, never medication).
 */
import { inWords, localISO, openWidget, parseWidgetCode, plan, view, widgetId, type WidgetBlob, type WidgetView } from '../src/widget/shared';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const config: any, args: any, Keychain: any, Request: any, ListWidget: any, Color: any, Font: any, Script: any,
  Alert: any, Notification: any, FileManager: any, DrawContext: any, Size: any, Path: any, Point: any, Rect: any, Safari: any;

const KEY = 'peryo.code';
const NEWS = 'peryo.news';
const CACHE = 'peryo-widget-cache.txt';

const PINK = new Color('#FF8AD0');
const DEEP = new Color('#C2257E');
const INK = new Color('#1B1A19');
const SAND = new Color('#F1ECE7');
const MUTED = Color.dynamic(new Color('#5E5853'), new Color('#B9B2AB'));
const BG = Color.dynamic(SAND, new Color('#1F1D1C'));
const FG = Color.dynamic(INK, new Color('#F6F2EE'));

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
    n.openURL = b?.app;
    n.setTriggerDate(r.at);
    await n.schedule();
  }
  if (b?.news && list.some((r) => r.id.startsWith('peryo-news'))) Keychain.set(NEWS, b.news.id);
  return list.length;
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

function dots(stack: any, v: WidgetView, size: number) {
  const row = stack.addStack();
  row.spacing = 4;
  for (const d of v.strip) {
    const dot = row.addStack();
    dot.size = new Size(size, size);
    dot.cornerRadius = size / 2;
    dot.backgroundColor = d.mark ? PINK : Color.dynamic(new Color('#E5DED7'), new Color('#3A3734'));
    if (d.today) { dot.borderColor = FG; dot.borderWidth = 2; }
  }
}

function build(v: WidgetView, b: WidgetBlob | null, family: string, hasCode: boolean, stale: boolean): any {
  const w = new ListWidget();
  if (b?.app) w.url = b.app;
  w.refreshAfterDate = new Date(Date.now() + 30 * 60_000);
  const day = v.cycleDay ? `Day ${v.cycleDay}` : 'Peryo';
  const when = v.cycleDay ? inWords(v.daysToNext) : !hasCode ? 'Tap to set up' : b?.paused ? '' : 'Open Peryo';

  if (family === 'accessoryInline') { w.addText(v.cycleDay ? `${day} · ${when}` : 'Peryo'); return w; }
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
    const t = w.addText(day); t.font = Font.boldRoundedSystemFont(16);
    const u = w.addText(when); u.font = Font.systemFont(13);
    if (v.cycleDay) { w.addSpacer(3); dots(w, { ...v, strip: v.strip.slice(0, 10) }, 7); }
    return w;
  }

  w.backgroundColor = BG;
  const top = w.addStack();
  top.centerAlignContent();
  const dot = top.addStack(); dot.size = new Size(12, 12); dot.cornerRadius = 6; dot.backgroundColor = PINK;
  top.addSpacer(6);
  const brand = top.addText('peryo'); brand.font = Font.boldRoundedSystemFont(13); brand.textColor = MUTED;
  if (stale) { top.addSpacer(); const s = top.addText('·'); s.textColor = MUTED; }
  w.addSpacer();

  const big = w.addText(day);
  big.font = Font.heavyRoundedSystemFont(family === 'small' ? 30 : 34);
  big.textColor = FG; big.minimumScaleFactor = 0.6; big.lineLimit = 1;
  if (when) {
    const sub = w.addText(v.cycleDay ? `next ${when}` : when);
    sub.font = Font.semiboldRoundedSystemFont(14); sub.textColor = v.daysToNext !== undefined && v.daysToNext <= 3 ? DEEP : MUTED;
  }
  if (family !== 'small' && v.cycleDay) {
    w.addSpacer(10);
    dots(w, v, 12);
    w.addSpacer(8);
    const ci = w.addText(v.checkedIn ? '✓ Checked in today' : 'Check in today');
    ci.font = Font.semiboldRoundedSystemFont(13); ci.textColor = v.checkedIn ? MUTED : DEEP;
  }
  return w;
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

  // Run inside Scriptable: a small menu
  const a = new Alert();
  a.title = 'Peryo widget';
  a.message = !code ? 'No code saved yet.'
    : !blob ? 'Couldn’t read your data. Check the code, or open Peryo once so it uploads.'
    : `${v.cycleDay ? `Day ${v.cycleDay} · ${inWords(v.daysToNext)}` : 'Ready'}${scheduled ? ` · ${scheduled} reminders set` : ''}.\nAdd it from your home screen: long-press → + → Scriptable → choose this script.`;
  a.addAction('Preview small');
  a.addAction('Preview medium');
  a.addAction(code ? 'Change code' : 'Enter code');
  if (blob?.app) a.addAction('Open Peryo');
  a.addCancelAction('Done');
  const i = await a.present();
  if (i === 0) await build(v, blob, 'small', !!code, stale).presentSmall();
  if (i === 1) await build(v, blob, 'medium', !!code, stale).presentMedium();
  if (i === 2) { Keychain.contains(KEY) && Keychain.remove(KEY); await askForCode(); }
  if (i === 3 && blob?.app) Safari.open(blob.app);
  Script.complete();
}

(globalThis as any).PERYO_WIDGET = main;
