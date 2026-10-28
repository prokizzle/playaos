import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { createChunkedSecureStorage } from '@/lib/supabase';
import * as SecureStore from 'expo-secure-store';

beforeEach(() => {
  (SecureStore as any).__reset();
});

// Restore any vi.spyOn overrides so a mockImplementation in one test can't leak
// into the next (a no-op setItemAsync spy would silently break later round-trips).
afterEach(() => {
  vi.restoreAllMocks();
});

describe('createChunkedSecureStorage', () => {
  describe('getItem — migration', () => {
    it('reads item stored with new AFTER_FIRST_UNLOCK accessibility', async () => {
      const storage = createChunkedSecureStorage();
      await storage.setItem('key', 'value');
      expect(await storage.getItem('key')).toBe('value');
    });

    it('migrates item stored with old default accessibility on read', async () => {
      // Simulate item written before the accessibility change (no options)
      await SecureStore.setItemAsync('key', 'legacy-value');

      const storage = createChunkedSecureStorage();
      const result = await storage.getItem('key');

      expect(result).toBe('legacy-value');
      // Migrated to AFTER_FIRST_UNLOCK and readable through the adapter.
      expect(
        await SecureStore.getItemAsync('key', {
          keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
        }),
      ).toBe('legacy-value');
      // The legacy variant is intentionally NOT deleted: on iOS a
      // deleteItemAsync(key) without options removes the item regardless of
      // accessibility and would wipe the value we just migrated. Subsequent
      // adapter reads still return the migrated value.
      expect(await storage.getItem('key')).toBe('legacy-value');
    });

    it('migrates multi-chunk item stored with old accessibility', async () => {
      const CHUNK = 'a'.repeat(1800);
      await SecureStore.setItemAsync('key', CHUNK);
      await SecureStore.setItemAsync('key.1', 'tail');

      const storage = createChunkedSecureStorage();
      const result = await storage.getItem('key');

      expect(result).toBe(CHUNK + 'tail');
      // Both chunks migrated and still readable through the adapter (the legacy
      // variants are left orphaned rather than deleted — see single-chunk test).
      expect(await storage.getItem('key')).toBe(CHUNK + 'tail');
    });

    it('returns null when item does not exist in either accessibility', async () => {
      const storage = createChunkedSecureStorage();
      expect(await storage.getItem('missing')).toBeNull();
    });
  });

  describe('removeItem', () => {
    it('removes item stored with new accessibility', async () => {
      const storage = createChunkedSecureStorage();
      await storage.setItem('key', 'value');
      await storage.removeItem('key');
      expect(await storage.getItem('key')).toBeNull();
    });

    it('removes item stored with old default accessibility (pre-migration)', async () => {
      await SecureStore.setItemAsync('key', 'legacy');
      const storage = createChunkedSecureStorage();
      await storage.removeItem('key');
      expect(await SecureStore.getItemAsync('key')).toBeNull();
    });

    it('removes all chunks from both accessibility variants', async () => {
      await SecureStore.setItemAsync('key', 'a'.repeat(1800));
      await SecureStore.setItemAsync('key.1', 'legacy-tail');
      const storage = createChunkedSecureStorage();
      await storage.removeItem('key');
      expect(await SecureStore.getItemAsync('key')).toBeNull();
      expect(await SecureStore.getItemAsync('key.1')).toBeNull();
    });
  });

  describe('setItem — cleanup', () => {
    it('removes leftover chunks from a previously longer value', async () => {
      const storage = createChunkedSecureStorage();
      const CHUNK = 'x'.repeat(1800);
      await storage.setItem('key', CHUNK + CHUNK); // 2 chunks
      await storage.setItem('key', 'short');        // 1 chunk — should clean up key.1
      expect(await SecureStore.getItemAsync('key.1', { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK })).toBeNull();
    });

    it('cleanup does not migrate old chunks being deleted', async () => {
      const storage = createChunkedSecureStorage();
      const CHUNK = 'x'.repeat(1800);
      // Write chunk.1 with old accessibility to simulate leftover
      await SecureStore.setItemAsync('key.1', 'old-tail');
      await storage.setItem('key', 'short'); // cleanup should delete key.1 without migrating
      expect(await SecureStore.getItemAsync('key.1')).toBeNull();
    });

    it('overwrites a pre-migration value in place without self-deleting', async () => {
      // Simulate pre-migration session stored with old default accessibility
      await SecureStore.setItemAsync('key', 'legacy-session');

      const storage = createChunkedSecureStorage();
      await storage.setItem('key', 'new-value');

      // The new value is written with AFTER_FIRST_UNLOCK and read back through
      // the adapter. We do NOT delete the base key during the write — on iOS
      // that delete is accessibility-agnostic and would wipe the value we just
      // wrote, destroying the session immediately after sign-in.
      expect(
        await SecureStore.getItemAsync('key', {
          keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
        }),
      ).toBe('new-value');
      expect(await storage.getItem('key')).toBe('new-value');
    });
  });

  // WAFFLECAMP-MOBILE-25: a locked keychain rejects writes ("User interaction is
  // not allowed"). Persisting/removing the session must never throw into the
  // caller (e.g. a background auto-refresh triggered by a query refetch).
  describe('write resilience when keychain is locked', () => {
    it('setItem swallows a keychain write rejection and best-effort clears the partial value', async () => {
      const storage = createChunkedSecureStorage();
      vi.spyOn(SecureStore, 'setItemAsync').mockRejectedValueOnce(
        new Error('User interaction is not allowed'),
      );
      // The cleanup delete may also fail while still locked — must stay swallowed.
      vi.spyOn(SecureStore, 'deleteItemAsync').mockRejectedValueOnce(
        new Error('User interaction is not allowed'),
      );
      await expect(storage.setItem('key', 'value')).resolves.toBeUndefined();
    });

    it('setItem clears the base key after a locked write so no truncated value remains', async () => {
      const storage = createChunkedSecureStorage();
      vi.spyOn(SecureStore, 'setItemAsync').mockRejectedValueOnce(
        new Error('User interaction is not allowed'),
      );
      const del = vi.spyOn(SecureStore, 'deleteItemAsync');
      await storage.setItem('key', 'value');
      expect(del).toHaveBeenCalledWith('key', expect.anything());
    });

    it('removeItem swallows a keychain delete rejection instead of throwing', async () => {
      const storage = createChunkedSecureStorage();
      vi.spyOn(SecureStore, 'deleteItemAsync').mockRejectedValueOnce(
        new Error('User interaction is not allowed'),
      );
      await expect(storage.removeItem('key')).resolves.toBeUndefined();
    });

    it('setItem re-throws errors that are NOT the device-locked case', async () => {
      const storage = createChunkedSecureStorage();
      vi.spyOn(SecureStore, 'setItemAsync').mockRejectedValueOnce(new Error('disk full'));
      await expect(storage.setItem('key', 'value')).rejects.toThrow('disk full');
    });

    it('removeItem re-throws errors that are NOT the device-locked case', async () => {
      const storage = createChunkedSecureStorage();
      vi.spyOn(SecureStore, 'deleteItemAsync').mockRejectedValueOnce(new Error('disk full'));
      await expect(storage.removeItem('key')).rejects.toThrow('disk full');
    });
  });

  // The session-vanishing-after-sign-in bug: a read that interleaves a
  // multi-chunk write reassembled a truncated session, which Supabase rejected
  // and then cleared. Writes must complete fully before any cleanup delete, and
  // operations must be serialized so reads never interleave writes.
  describe('atomic, serialized writes', () => {
    it('clears existing chunks before writing, and never deletes the base AFTER writing it', async () => {
      const storage = createChunkedSecureStorage();
      const calls: string[] = [];
      vi.spyOn(SecureStore, 'setItemAsync').mockImplementation(async (k: string) => {
        calls.push(`set:${k}`);
      });
      vi.spyOn(SecureStore, 'deleteItemAsync').mockImplementation(async (k: string) => {
        calls.push(`del:${k}`);
      });
      vi.spyOn(SecureStore, 'getItemAsync').mockResolvedValue(null);

      await storage.setItem('key', 'A'.repeat(1800) + 'B'.repeat(400)); // 2 chunks

      expect(calls).toContain('set:key');
      expect(calls).toContain('set:key.1');
      // The base is cleared first, then written. Critically, the base must never
      // be deleted AFTER its write — that iOS-accessibility-agnostic delete is
      // what wiped the session immediately after writing it.
      const lastSetKey = calls.lastIndexOf('set:key');
      const lastDelKey = calls.lastIndexOf('del:key');
      expect(lastSetKey).toBeGreaterThan(lastDelKey);
    });

    it('a read queued during a multi-chunk write returns the complete value', async () => {
      const storage = createChunkedSecureStorage();
      const big = 'X'.repeat(1800) + 'Y'.repeat(900); // 2 chunks

      // Start the write but do not await it, then immediately queue a read.
      const writeP = storage.setItem('session', big);
      const readP = storage.getItem('session');

      await writeP;
      // Serialization guarantees the read runs after the write completes, so it
      // never sees a base-present-tail-missing truncation.
      expect(await readP).toBe(big);
    });

    it('keeps the op queue alive after a failed operation', async () => {
      const storage = createChunkedSecureStorage();
      // First write rejects (non-locked) and must propagate...
      vi.spyOn(SecureStore, 'setItemAsync').mockRejectedValueOnce(new Error('disk full'));
      await expect(storage.setItem('a', 'x')).rejects.toThrow('disk full');

      // ...but the serialized queue must not be wedged: a later op still runs.
      await storage.setItem('b', 'y');
      expect(await storage.getItem('b')).toBe('y');
    });
  });
});
