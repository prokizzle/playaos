import { describe, expect, it, vi } from 'vitest';

const { storage } = vi.hoisted(() => ({ storage: new Map<string, string>() }));
vi.mock('@/lib/mmkv-storage', () => ({
  syncStorage: { removeItem: (key: string) => storage.delete(key) },
}));
import { clearRetiredBurnCache } from '@/lib/retired-burn-cache';

describe('retired Burn cache upgrade', () => {
  it('removes downloaded discovery data without touching pending camp work or favorites', () => {
    storage.clear();
    storage.set('burn/bm_events', 'downloaded events');
    storage.set('burn/bm_events__m', 'sync metadata');
    storage.set('wafflecamp-offline-mutation-queue', 'pending packing update');
    storage.set('wafflecamp-query-cache', 'camp data');
    storage.set('burn-favorites', 'saved favorites');
    clearRetiredBurnCache();
    clearRetiredBurnCache();
    expect([...storage.entries()]).toEqual([
      ['wafflecamp-offline-mutation-queue', 'pending packing update'],
      ['wafflecamp-query-cache', 'camp data'],
      ['burn-favorites', 'saved favorites'],
    ]);
  });
});
