import { describe, expect, it } from 'vitest';
import { mergeEnvelopes } from './merge';
import type { Envelope } from './types';

const env = <T extends Envelope['type']>(id: string, type: T, data: Envelope<T>['data'], updatedAt: number, deviceId = 'A', extra: Partial<Envelope> = {}): Envelope =>
  ({ id, type, data, updatedAt, deviceId, schema: 1, ...extra }) as Envelope;

describe('merge', () => {
  it('takes records only one side has, and flags upload when local has extra', () => {
    const r = mergeEnvelopes([env('a', 'profile', { lifeStage: 'cycling' }, 1)], [env('b', 'profile', { lifeStage: 'pregnant' }, 1)]);
    expect(r.toLocal.map((e) => e.id)).toEqual(['b']);
    expect(r.needUpload).toBe(true);
  });

  it('newer change wins', () => {
    const r = mergeEnvelopes(
      [env('p', 'profile', { lifeStage: 'cycling' }, 10)],
      [env('p', 'profile', { lifeStage: 'pregnant' }, 20, 'B')],
    );
    expect((r.merged[0].data as { lifeStage: string }).lifeStage).toBe('pregnant');
    expect(r.needUpload).toBe(false);
  });

  it('a newer delete (tombstone) wins over an older edit', () => {
    const r = mergeEnvelopes(
      [env('s', 'sex', { id: 's', date: '2026-12-01', kind: 'solo' }, 10)],
      [env('s', 'sex', { id: 's', date: '2026-12-01', kind: 'solo' }, 20, 'B', { deleted: true })],
    );
    expect(r.merged[0].deleted).toBe(true);
  });

  it('a day merges field by field: period on iPhone + check-in on iPad both survive', () => {
    const phone = env('d', 'day', { date: '2026-12-06', flow: 'medium' }, 100, 'phone', { ft: { flow: 100 } });
    const ipad = env('d', 'day', { date: '2026-12-06', cramps: 6, mood: { low: 3 } }, 200, 'ipad', { ft: { cramps: 200, mood: 200 } });
    const r = mergeEnvelopes([phone], [ipad]);
    expect(r.merged[0].data).toEqual({ date: '2026-12-06', flow: 'medium', cramps: 6, mood: { low: 3 } });
    expect(r.needUpload).toBe(true);
    expect(r.toLocal.length).toBe(1);
  });

  it('clearing a field later wins over the old value', () => {
    const a = env('d', 'day', { date: '2026-12-06' }, 300, 'phone', { ft: { flow: 300 }, deleted: true });
    const b = env('d', 'day', { date: '2026-12-06', flow: 'light' }, 100, 'ipad', { ft: { flow: 100 } });
    const r = mergeEnvelopes([a], [b]);
    expect(r.merged[0].data).toEqual({ date: '2026-12-06' });
    expect(r.merged[0].deleted).toBe(true);
  });

  it('identical copies need nothing', () => {
    const e = env('p', 'profile', { lifeStage: 'cycling' }, 10);
    const r = mergeEnvelopes([e], [{ ...e }]);
    expect(r.toLocal).toEqual([]);
    expect(r.needUpload).toBe(false);
  });

  it('merging is order-independent (both devices converge)', () => {
    const x = env('d', 'day', { date: '2026-12-06', flow: 'heavy' }, 100, 'phone', { ft: { flow: 100 } });
    const y = env('d', 'day', { date: '2026-12-06', flow: 'light', skin: 'acne' }, 150, 'ipad', { ft: { flow: 150, skin: 150 } });
    expect(mergeEnvelopes([x], [y]).merged[0].data).toEqual(mergeEnvelopes([y], [x]).merged[0].data);
  });
});
