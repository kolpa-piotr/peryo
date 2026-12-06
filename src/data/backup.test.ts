import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { Store } from './store';
import { daysCsv, makeBackup, pairingPayload, parsePairing, restoreBackup } from './backup';
import { deriveSyncIdentity, exportRawKey } from './crypto';

let n = 0;
const fresh = () => Store.open(`bk-${Date.now()}-${n++}`);

describe('pairing', () => {
  it('round-trips the key and refuses other servers', async () => {
    const s = await fresh();
    const raw = await exportRawKey(s.keys.dataKey);
    const code = pairingPayload('https://peryo-sync.kolpa.workers.dev', raw);
    expect(parsePairing(code, 'https://peryo-sync.kolpa.workers.dev')).toEqual(raw);
    expect(() => parsePairing(code, 'https://other.workers.dev')).toThrow();
    expect(() => parsePairing('hello', 'https://peryo-sync.kolpa.workers.dev')).toThrow();
  });

  it('a paired device gets the same vault id and token, and reads the same data', async () => {
    const phone = await fresh();
    await phone.updateDay('2026-12-01', { flow: 'heavy' });
    const ipad = await fresh();
    await ipad.adoptKey(await exportRawKey(phone.keys.dataKey));
    expect(await deriveSyncIdentity(ipad.keys.dataKey)).toEqual(await deriveSyncIdentity(phone.keys.dataKey));
    // the backup made on the phone opens on the iPad
    const backup = await (await makeBackup(phone)).text();
    expect((await restoreBackup(ipad, backup)).added).toBe(1);
    expect(ipad.state.days.get('2026-12-01')?.flow).toBe('heavy');
  });
});

describe('backup', () => {
  it('is encrypted and refuses a device with another key', async () => {
    const a = await fresh();
    await a.updateDay('2026-12-01', { flow: 'heavy', note: 'secret words' });
    const text = await (await makeBackup(a)).text();
    expect(text).not.toContain('secret');
    expect(text).not.toContain('heavy');
    const b = await fresh();
    await expect(restoreBackup(b, text)).rejects.toThrow(/different key/);
  });

  it('restoring merges instead of overwriting', async () => {
    const s = await fresh();
    await s.updateDay('2026-12-01', { flow: 'light' });
    const text = await (await makeBackup(s)).text();
    await s.updateDay('2026-12-02', { flow: 'medium' });
    await restoreBackup(s, text);
    expect(s.state.days.size).toBe(2);
  });
});

describe('csv', () => {
  it('exports days with escaping', () => {
    const csv = daysCsv([{ date: '2026-12-02', flow: 'light', note: 'a, "b"' }, { date: '2026-12-01', otherPain: ['legs', 'migraine'] }]);
    const lines = csv.split('\n');
    expect(lines[1].startsWith('2026-12-01')).toBe(true);
    expect(lines[1]).toContain('legs migraine');
    expect(lines[2]).toContain('"a, ""b"""');
  });
});
