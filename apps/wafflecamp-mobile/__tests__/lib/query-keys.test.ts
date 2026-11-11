import { describe, expect, it } from 'vitest';
import { isUnscopedEventKey, queryKeys } from '@/lib/query-keys';

const HOST = 'https://api.test';

describe('isUnscopedEventKey (playa-0i3qp.11.4.7)', () => {
  it.each([
    ['packing', queryKeys.packingApi('user-1', HOST, null)],
    ['profile', queryKeys.profileApi('user-1', HOST, null)],
    ['shifts', queryKeys.shiftsApi('user-1', HOST, null, 'available', '2026-08-01')],
  ])('matches the %s read the server picked the event for', (_family, key) => {
    expect(isUnscopedEventKey(key, 'user-1')).toBe(true);
  });

  it.each([
    ['an event-pinned packing read', queryKeys.packingApi('user-1', HOST, 'event-1')],
    ['an event-pinned profile read', queryKeys.profileApi('user-1', HOST, 'event-1')],
    ['the packing invalidation prefix', queryKeys.packingApi('user-1', HOST)],
    ['the profile invalidation prefix', queryKeys.profileApi('user-1', HOST)],
    ["another account's profile read", queryKeys.profileApi('user-2', HOST, null)],
  ])('leaves %s', (_label, key) => {
    expect(isUnscopedEventKey(key, 'user-1')).toBe(false);
  });
});
