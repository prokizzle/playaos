/**
 * Per-request timeout for Supabase HTTP calls (PLA-1247).
 *
 * supabase-js has no request timeout of its own, so when Supabase is starved a
 * query hangs until Vercel kills the function at `maxDuration` (60s) — the
 * visitor sees a spinner for a minute and then a platform error. Aborting
 * early turns that into a fast, catchable failure the error boundary can show.
 *
 * Ported from waffles-admin #609.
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

/**
 * Bound a promise so it rejects after `timeoutMs` instead of hanging — the
 * non-fetch counterpart to {@link withFetchTimeout} (e.g. Drizzle pooler
 * queries, which have no abort signal). The abandoned work keeps running;
 * the caller fails fast and can render a retry/error surface.
 */
export function withTimeout<T>(promise: Promise<T>, timeoutMs: number = SUPABASE_REQUEST_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out after ${timeoutMs}ms`)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
