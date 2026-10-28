# Pattern: Chunked and serialized secure storage

## Description
Use the existing adapter to serialize access and split oversized credential values across secure keys.

## When to Use
Persisting native sessions or pending public OAuth transactions.

## Pattern
Call the adapter API, not ad hoc SecureStore operations for session values. Reads, writes and removals share one promise chain. Rejected operations release the chain; stale tail chunks are cleared by the implementation. Values are chunked at 1800 characters with AFTER_FIRST_UNLOCK handling. Keep native OAuth keys separate from legacy session keys; do not claim multi-key writes are database transactions.

## Example
Excerpt from [lib/auth/secure-storage.ts](../../../lib/auth/secure-storage.ts):

```typescript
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
```

## Files Using This Pattern
- [lib/auth/secure-storage.ts](../../../lib/auth/secure-storage.ts)
- [lib/supabase.ts](../../../lib/supabase.ts)
- [lib/auth/playaos.ts](../../../lib/auth/playaos.ts)
- [__tests__/lib/supabase.test.ts](../../../__tests__/lib/supabase.test.ts)

## Related
- [Decision: Runtime authentication and mixed data access](../../decisions/002-auth-and-backend-boundaries.md)
- [Decision: Native permissions, notifications, and lifecycle handling](../../decisions/007-native-integrations.md)
- [Feature: Sign-in and account management](../../intent/feature-authentication-and-account.md)

## Status
- **Created:** 2026-10-09 (Phase: Learn)
- **Status:** Active
- **Note:** Examples are verbatim excerpts of the existing source, not new implementations.

## Logout verification

Handle the SDK returned `error` rather than only rejected promises. The pinned SDK removes its saved session even on logout endpoint HTTP503; [the real-SDK regression](../../../__tests__/lib/auth/sign-out-storage.test.ts) verifies the chunked value is gone and a new client starts signed out. The app checks `getSession()` before reporting completion. [Client security boundaries](../../decisions/017-client-security-boundaries.md) records the decision.
