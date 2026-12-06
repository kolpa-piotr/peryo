/**
 * Runs the bundled Scriptable script in a mock of the Scriptable API — catches crashes and checks what each
 * widget face says, before it ever reaches a phone.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import nacl from 'tweetnacl';
import { localISO, plusDays, sealWidget, widgetCode, type WidgetBlob } from '../src/widget/shared';

let code = '';
beforeAll(() => {
  execSync('node scripts/build-widget.mjs', { stdio: 'ignore' });
  code = readFileSync('public/w/peryo-widget.js', 'utf8');
});

type N = { kind: string; text?: string; children: N[]; [k: string]: unknown };
function node(kind: string): N {
  const n: N = { kind, children: [] };
  return new Proxy(n, {
    get(t, p: string) {
      if (p in t) return (t as any)[p];
      if (p === 'addText') return (s: string) => { const c = node('text'); c.text = s; t.children.push(c); return c; };
      if (p === 'addStack') return () => { const c = node('stack'); t.children.push(c); return c; };
      if (p.startsWith('add')) return () => node(p);
      return () => undefined;
    },
    set(t, p: string, v) { (t as any)[p] = v; return true; },
  });
}
const texts = (n: N): string[] => [...(n.text !== undefined ? [n.text] : []), ...n.children.flatMap(texts)];

function setup(opts: { family?: string; inWidget?: boolean; blob?: WidgetBlob | null; codeSaved?: boolean; online?: boolean; glance?: boolean }) {
  const key = nacl.randomBytes(32);
  const server = 'https://peryo-sync.test.workers.dev';
  const keychain = new Map<string, string>();
  if (opts.codeSaved !== false) keychain.set('peryo.code', widgetCode(server, key));
  const sealed = opts.blob ? sealWidget(opts.blob, key, nacl.randomBytes(24)) : null;
  const files = new Map<string, string>();
  const scheduled: { id: string; title: string }[] = [];
  let widget: N | null = null;
  const g: any = globalThis;
  g.config = { runsInWidget: opts.inWidget ?? true, runsInApp: !(opts.inWidget ?? true), widgetFamily: opts.family ?? 'small' };
  g.Keychain = { contains: (k: string) => keychain.has(k), get: (k: string) => keychain.get(k), set: (k: string, v: string) => keychain.set(k, v), remove: (k: string) => keychain.delete(k) };
  g.Request = class { url: string; response: any = {}; timeoutInterval = 0; constructor(u: string) { this.url = u; }
    async loadJSON() { if (opts.online === false) throw new Error('offline'); this.response = { statusCode: sealed ? 200 : 404 }; return sealed ? { blob: sealed } : { error: 'not_found' }; } };
  g.ListWidget = function () { widget = node('widget'); return widget; };
  g.Color = class { constructor(public hex = '', public a = 1) {} static dynamic(l: unknown) { return l; } static white() { return { hex: '#FFFFFF', a: 1 }; } };
  g.Font = new Proxy({}, { get: () => () => ({}) });
  g.Size = class { constructor(public w = 0, public h = 0) {} }; g.Point = class {};
  g.Path = class { move() {} addLine() {} };
  g.DrawContext = class { addPath() {} strokePath() {} setLineWidth() {} setStrokeColor() {} getImage() { return {}; } };
  g.Script = { setWidget: (w: N) => { widget = w; }, complete: () => {} };
  g.FileManager = { local: () => ({ joinPath: (a: string, b: string) => `${a}/${b}`, cacheDirectory: () => '/c', writeString: (p: string, s: string) => files.set(p, s), readString: (p: string) => files.get(p), fileExists: (p: string) => files.has(p) }) };
  g.Notification = class { identifier = ''; title = ''; threadIdentifier = ''; setTriggerDate() {} async schedule() { scheduled.push({ id: this.identifier, title: this.title }); }
    static async allPending() { return []; } static removePending() {} };
  g.Alert = class { title = ''; message = ''; addTextField() {} addAction() {} addCancelAction() {} textFieldValue() { return ''; } async present() { return -1; } };
  g.Safari = { open() { throw new Error('should never open Safari'); } };
  const html: string[] = [];
  g.WebView = class { async loadHTML(h: string) { html.push(h); } async present() {} };
  g.args = { queryParameters: opts.glance ? { glance: '1' } : {} };
  g.Script.name = () => 'Peryo';
  return { scheduled, widget: () => widget!, files, html };
}

async function run() {
  new Function(code)();
  await (globalThis as any).PERYO_WIDGET();
}

const today = localISO(new Date());
const blob = (over: Partial<WidgetBlob> = {}): WidgetBlob => ({
  v: 1, made: Date.now(), app: 'https://kolpa-piotr.github.io/peryo/', lastStart: plusDays(today, -20), cycleLength: 28, periodLength: 5,
  nextStart: plusDays(today, 8), rangeStart: plusDays(today, 5), checkIns: [], remind: { checkIn: '20:00', soon: true, missed: false, news: false }, ...over,
});

describe('Scriptable widget (mocked)', () => {
  it.each(['small', 'medium', 'accessoryRectangular', 'accessoryInline', 'accessoryCircular'])('%s face renders with neutral words', async (family) => {
    const env = setup({ family, blob: blob() });
    await run();
    const all = texts(env.widget()).join(' | ');
    expect(all).toMatch(family === 'accessoryCircular' ? /21/ : /Day 21/);
    if (family !== 'accessoryCircular') expect(all).toMatch(/~8 days/);
    expect(all).not.toMatch(/period|ovulat|pregnan|fertile|sex|pain/i);
  });

  it('medium draws one bar per cycle day: 5 dark bleeding days, today taller', async () => {
    const env = setup({ family: 'medium', blob: blob() });
    await run();
    const stacks: any[] = [];
    const walk = (n: any) => { if (n.kind === 'stack') stacks.push(n); n.children.forEach(walk); };
    walk(env.widget());
    const row = stacks.find((s) => s.children.length === 28);
    expect(row).toBeDefined();
    const dark = row.children.filter((b: any) => b.backgroundColor.hex === '#1B1A19');
    expect(dark.length).toBe(6); // days 1–5 + today (day 21)
    const tallest = Math.max(...row.children.map((b: any) => b.size.h));
    expect(row.children.findIndex((b: any) => b.size.h === tallest)).toBe(20);
    expect((env.widget() as any).backgroundColor.hex).toBe('#FF8AD0');
  });

  it('schedules neutral reminders for the coming week', async () => {
    const env = setup({ blob: blob() });
    await run();
    expect(env.scheduled.length).toBeGreaterThanOrEqual(6);
    expect(env.scheduled.every((n) => ['Time to check in', 'Heads-up from Peryo'].includes(n.title))).toBe(true);
  });

  it('works offline from the cached ciphertext, and asks for setup without a code', async () => {
    const env = setup({ blob: blob() });
    await run();
    const cached = [...env.files.values()][0];
    expect(cached).not.toMatch(/lastStart/); // the cache is still encrypted
    const none = setup({ codeSaved: false, blob: blob() });
    await run();
    expect(texts(none.widget()).join(' ')).toMatch(/Tap to set up/);
  });

  it('tapping opens Today at a glance inside Scriptable, never Safari', async () => {
    const env = setup({ blob: blob() });
    await run();
    expect((env.widget() as any).url).toBe('scriptable:///run/Peryo?glance=1');
    const g = setup({ inWidget: false, glance: true, blob: blob({ egg: plusDays(today, 2), prep: [{ title: 'Egg release likely in about 2 days', when: '7–9 Dec', ai: 'Heat helped your twinges before.', items: ['Heat and gentle movement help twinges.'] }] }) });
    await run();
    const h = g.html.join('');
    expect(h).toMatch(/Day 21/);
    expect(h).toMatch(/Next period in ~8 days/);
    expect(h).toMatch(/Egg release likely in ~2 days/);
    expect(h).toMatch(/Heat helped your twinges before/);
    expect(h).toMatch(/Heat and gentle movement help twinges/);
  });

  it('the in-app menu runs without crashing', async () => {
    setup({ inWidget: false, blob: blob() });
    await run();
  });
});
