import { syncStorage } from '@/lib/mmkv-storage';

/** Remove downloaded discovery data; preserve favorites and all camp/offline mutation state. */
export function clearRetiredBurnCache() {
  for (const table of ['bm_camps', 'bm_art', 'bm_events', 'bm_occurrences', 'bm_sync_meta']) {
    syncStorage.removeItem(`burn/${table}`);
    syncStorage.removeItem(`burn/${table}__m`);
  }
}
