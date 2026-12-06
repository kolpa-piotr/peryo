import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { Store } from './store';

let n = 0;
const fresh = () => Store.open(`test-${Date.now()}-${n++}`);

describe('encrypted store', () => {
  it('round-trips data through encryption', async () => {
    const s = await fresh();
    await s.saveProfile({ lifeStage: 'cycling', age: 27, usualCycleLength: 29 });
    await s.updateDay('2026-12-01', { flow: 'heavy' });
    await s.reload();
    expect(s.state.profile.age).toBe(27);
    expect(s.state.days.get('2026-12-01')?.flow).toBe('heavy');
  });

  it('stores nothing readable — no dates, no flow words, no field names', async () => {
    const s = await fresh();
    await s.saveProfile({ lifeStage: 'pregnant', age: 27 });
    await s.updateDay('2026-12-01', { flow: 'heavy' });
    const rows = await s.rawVault.rawRows();
    expect(rows.length).toBe(2);
    const dump = rows
      .map((r) => r.id + new TextDecoder('latin1').decode(new Uint8Array(r.ct)))
      .join('|');
    for (const word of ['2026', 'heavy', 'flow', 'pregnant', 'lifeStage', 'day']) {
      expect(dump).not.toContain(word);
    }
  });

  it('uses the same opaque id for the same day, so edits overwrite instead of duplicating', async () => {
    const s = await fresh();
    await s.updateDay('2026-12-01', { flow: 'light' });
    await s.updateDay('2026-12-01', { flow: 'medium' });
    expect((await s.rawVault.rawRows()).length).toBe(1);
    await s.reload();
    expect(s.state.days.get('2026-12-01')?.flow).toBe('medium');
  });

  it('clearing a day leaves a tombstone and hides the day', async () => {
    const s = await fresh();
    await s.updateDay('2026-12-01', { flow: 'light' });
    await s.updateDay('2026-12-01', { flow: undefined });
    await s.reload();
    expect(s.state.days.has('2026-12-01')).toBe(false);
  });

  it('rejects a ciphertext moved onto another record id (AAD binding)', async () => {
    const s = await fresh();
    await s.updateDay('2026-12-01', { flow: 'light' });
    await s.updateDay('2026-12-02', { flow: 'heavy' });
    const [a, b] = await s.rawVault.rawRows();
    const { open } = await import('./crypto');
    await expect(open(s.rawVault.keys.dataKey, a.id, a.schema, b)).rejects.toThrow();
  });
});

describe('phase 2 records', () => {
  it('stores a full check-in, sex logs and missed-log answers, all encrypted', async () => {
    const s = await fresh();
    await s.updateDay('2026-12-01', { flow: 'medium', cramps: 6, otherPain: ['lower_back'], mood: { low: 4 }, checkInDone: true });
    await s.saveSex({ date: '2026-12-01', kind: 'partner', desire: 4 });
    await s.answerMissedLog('2026-10-01');
    await s.reload();
    expect(s.state.days.get('2026-12-01')?.cramps).toBe(6);
    expect(s.state.sex[0].kind).toBe('partner');
    expect(s.state.cycleAnswers[0].cycleStart).toBe('2026-10-01');
    const dump = (await s.rawVault.rawRows()).map((r) => r.id + new TextDecoder('latin1').decode(new Uint8Array(r.ct))).join('|');
    for (const word of ['partner', 'cramps', 'lower_back', 'desire']) expect(dump).not.toContain(word);
  });

  it('clearing a field removes it; empty lists and text count as cleared', async () => {
    const s = await fresh();
    await s.updateDay('2026-12-01', { otherPain: ['migraine'], note: 'hi' });
    await s.updateDay('2026-12-01', { otherPain: [], note: '' });
    await s.reload();
    expect(s.state.days.has('2026-12-01')).toBe(false);
  });

  it('deleting a sex log hides it', async () => {
    const s = await fresh();
    await s.saveSex({ date: '2026-12-01', kind: 'solo' });
    await s.deleteSex(s.state.sex[0]);
    await s.reload();
    expect(s.state.sex.length).toBe(0);
  });
});
