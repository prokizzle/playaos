import * as SecureStore from 'expo-secure-store';
import { logger } from '@/lib/logger';

const CHUNK_SIZE = 1800; // Stay under SecureStore's 2048-byte limit

// iOS Keychain rejects access while the device is locked with this message.
// Only this error is safe to swallow on writes — any other failure (e.g. a
// mid-chunk write error that would leave a truncated value) must surface so the
// caller doesn't persist a corrupt session.
function isKeychainLockedError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return message.toLowerCase().includes('user interaction is not allowed');
}

/**
 * SecureStore adapter that chunks large values to avoid the 2048-byte limit.
 * Supabase session JWTs regularly exceed this, so we split them across
 * multiple keys: "key", "key.1", "key.2", etc.
 */
export function createChunkedSecureStorage() {
  const options = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

  // Read one chunk, migrating it to AFTER_FIRST_UNLOCK if it was stored with
  // the old default (WHEN_UNLOCKED). iOS Keychain uses kSecAttrAccessible as a
  // search filter, so items written without options won't be found with options.
  // Returns null only when the chunk is genuinely absent. Read errors (e.g.
  // device locked → "User interaction is not allowed") propagate so callers can
  // distinguish "missing" from "failed" — getItem handles that below so a
  // mid-chunk failure never yields a truncated value.
  async function getChunk(key: string): Promise<string | null> {
    const value = await SecureStore.getItemAsync(key, options);
    if (value !== null) return value;

    const legacy = await SecureStore.getItemAsync(key);
    if (legacy !== null) {
      // Migrate to AFTER_FIRST_UNLOCK by rewriting with options. Do NOT delete
      // the legacy key afterward: deleteItemAsync(key) without options removes
      // the item regardless of accessibility and would delete the migrated
      // value we just wrote. The orphaned WHEN_UNLOCKED variant is harmless —
      // reads with `options` return the migrated value first.
      await SecureStore.setItemAsync(key, legacy, options);
    }
    return legacy;
  }

  // Check existence without migrating — used where the chunk will be deleted anyway.
  async function chunkExists(key: string): Promise<boolean> {
    try {
      const v =
        (await SecureStore.getItemAsync(key, options)) ?? (await SecureStore.getItemAsync(key));
      return v !== null;
    } catch {
      return false;
    }
  }

  // Delete the base key and every tail chunk, in BOTH accessibility variants.
  // Used to fully clear a key before a fresh write and on removeItem, so no
  // leftover higher-index chunk (from a previously longer value) or legacy
  // WHEN_UNLOCKED variant can survive and corrupt a later read.
  async function clearChunks(key: string): Promise<void> {
    await SecureStore.deleteItemAsync(key, options);
    await SecureStore.deleteItemAsync(key);
    let i = 1;
    while (await chunkExists(`${key}.${i}`)) {
      await SecureStore.deleteItemAsync(`${key}.${i}`, options);
      await SecureStore.deleteItemAsync(`${key}.${i}`);
      i++;
    }
  }

  async function getItemImpl(key: string): Promise<string | null> {
    try {
      const first = await getChunk(key);
      if (first === null) return null;

      let result = first;
      let i = 1;
      while (true) {
        const chunk = await getChunk(`${key}.${i}`);
        if (chunk === null) break;
        result += chunk;
        i++;
      }
      return result;
    } catch (err) {
      // Keychain may be unavailable (e.g. device locked → "User interaction is
      // not allowed"). Return null (treated as no session) rather than a
      // truncated value, and never stall the resume run loop.
      logger.warn('SecureStore read failed', { error: err, context: 'getItem' });
      return null;
    }
  }

  async function setItemImpl(key: string, value: string): Promise<void> {
    const chunks: string[] = [];
    for (let i = 0; i < value.length; i += CHUNK_SIZE) {
      chunks.push(value.slice(i, i + CHUNK_SIZE));
    }

    try {
      // Clear every existing chunk (base + tail, both accessibility variants)
      // BEFORE writing the new value. Ops are serialized, so no read can
      // interleave and see an empty/partial state. Clearing first guarantees
      // the new value has no leftover higher-index chunk (from a previously
      // longer value) and no legacy WHEN_UNLOCKED variant to fall back to — both
      // of which would otherwise be appended by getItem's read-until-null and
      // corrupt the session. If the write below then fails we're left with no
      // value (clean re-auth) rather than a stale/corrupt mix.
      await clearChunks(key);

      // Write the full value: base key + every tail chunk, all with
      // AFTER_FIRST_UNLOCK. setItemAsync overwrites in place; we never delete
      // the base afterward (on iOS deleteItemAsync(key) without the
      // accessibility option removes the item regardless of accessibility and
      // would wipe the chunk just written).
      for (let i = 0; i < chunks.length; i++) {
        const chunkKey = i === 0 ? key : `${key}.${i}`;
        await SecureStore.setItemAsync(chunkKey, chunks[i], options);
      }

      // Diagnostic: confirm the base persisted right after writing.
      const readBack = await SecureStore.getItemAsync(key, options);
      logger.info('SecureStore setItem', {
        context: 'securestore-diag',
        key,
        chunks: chunks.length,
        length: value.length,
        readBackPersisted: readBack !== null,
      });
    } catch (err) {
      // Only swallow the device-locked case; anything else must surface.
      if (!isKeychainLockedError(err)) throw err;
      // Locked mid-write may have left a partial value. Best-effort delete the
      // base in BOTH variants so getItem reads null (clean no-session) rather
      // than a truncated/legacy-fallback value.
      try {
        await SecureStore.deleteItemAsync(key, options);
        await SecureStore.deleteItemAsync(key);
      } catch {
        // still locked — nothing more we can do here
      }
      logger.warn('SecureStore write skipped — device locked', {
        error: err,
        context: 'setItem',
      });
    }
  }

  async function removeItemImpl(key: string): Promise<void> {
    try {
      // Diagnostic: surface when the session key is deleted (e.g. supabase-js
      // _removeSession), to distinguish "never persisted" from "set then wiped".
      logger.info('SecureStore removeItem', { context: 'securestore-diag', key });
      await clearChunks(key);
    } catch (err) {
      if (!isKeychainLockedError(err)) throw err;
      logger.warn('SecureStore remove skipped — device locked', {
        error: err,
        context: 'removeItem',
      });
    }
  }

  // Serialize every keychain operation. Supabase fires reads (getSession,
  // auto-refresh) concurrently with writes (setSession after OAuth); without
  // serialization a read can interleave a multi-chunk write and reassemble a
  // truncated session, which Supabase rejects → it clears the session and the
  // user is bounced right after signing in. The chain never rejects so one
  // failed op can't wedge the queue.
  let opChain: Promise<unknown> = Promise.resolve();
  function serialize<T>(op: () => Promise<T>): Promise<T> {
    // opChain is always a *resolved* promise (the tail .then swallows both
    // outcomes), so .then(op) always runs op after the previous op settles.
    const run = opChain.then(op);
    opChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  return {
    getItem(key: string): Promise<string | null> {
      return serialize(() => getItemImpl(key));
    },
    setItem(key: string, value: string): Promise<void> {
      return serialize(() => setItemImpl(key, value));
    },
    removeItem(key: string): Promise<void> {
      return serialize(() => removeItemImpl(key));
    },
  };
}
