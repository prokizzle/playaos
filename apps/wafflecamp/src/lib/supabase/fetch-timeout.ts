/**
 * Per-request timeout for Supabase HTTP calls.
 *
 * supabase-js has no request timeout of its own, so when Supabase is starved a
 * query hangs until Vercel kills the function at `maxDuration` (60s) — the
 * visitor sees a spinner for a minute and then a platform error. Aborting
 * early turns that into a fast, catchable failure the error boundary can show.
 *
 * The abort surfaces as a "timeout" error, which `isTransientSupabaseError`
 * already classifies as transient.
 */
export const SUPABASE_REQUEST_TIMEOUT_MS = 10_000;

export function withFetchTimeout(
  baseFetch: typeof globalThis.fetch = globalThis.fetch,
  timeoutMs: number = SUPABASE_REQUEST_TIMEOUT_MS,
): typeof globalThis.fetch {
  return (input, init) => {
    // Passing `signal` in init replaces a Request input's own signal, so fold
    // that one in too — otherwise aborting the Request would stop working.
    const callerSignal = init?.signal ?? (input instanceof Request ? input.signal : null);
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = callerSignal ? AbortSignal.any([callerSignal, timeoutSignal]) : timeoutSignal;
    return baseFetch(input, { ...init, signal });
  };
}
