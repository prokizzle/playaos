/**
 * Retry helpers for Supabase calls that fail at the transport layer.
 *
 * Every Supabase call from a serverless function is an HTTPS request, so a
 * pooled connection can be reset mid-flight ("Client network socket
 * disconnected before secure TLS connection was established"). Those failures
 * are not application errors and clear on an immediate retry.
 */

const TRANSIENT_ERROR_PATTERN = /fetch failed|network|timeout|ECONNRESET|ETIMEDOUT|socket/i;

/**
 * PostgreSQL / PostgREST error codes that indicate a temporary database
 * unavailability rather than an application bug:
 *
 * - "57014" — canceling statement due to statement timeout
 * - "PGRST002" — PostgREST could not query the database for the schema cache
 */
const TRANSIENT_DB_ERROR_CODES = new Set(["57014", "PGRST002"]);

/** Short, front-loaded backoff — a reset connection is usually replaced at once. */
export const DEFAULT_TRANSIENT_RETRY_DELAYS_MS = [250, 1_000] as const;

export function isTransientSupabaseError(error: { message?: string } | null | undefined): boolean {
  return TRANSIENT_ERROR_PATTERN.test(error?.message ?? "");
}

/**
 * Returns true when the Supabase error is a database-level infrastructure
 * failure (statement timeout, schema cache unavailable) rather than an
 * application-level error. Callers should abort their current operation and
 * let the next scheduled run retry, instead of logging one error per row.
 */
export function isTransientDatabaseError(error: { code?: string } | null | undefined): boolean {
  return TRANSIENT_DB_ERROR_CODES.has(error?.code ?? "");
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Run a Supabase query, retrying only while it fails transiently.
 *
 * Returns the last result either way — the caller decides whether an exhausted
 * retry is fatal — so this never converts a query error into a throw.
 */
export async function retryOnTransientError<T extends { error: { message?: string } | null }>(
  run: () => PromiseLike<T>,
  delaysMs: readonly number[] = DEFAULT_TRANSIENT_RETRY_DELAYS_MS,
): Promise<T> {
  let result = await run();

  for (const delay of delaysMs) {
    if (!result.error || !isTransientSupabaseError(result.error)) return result;
    await wait(delay);
    result = await run();
  }

  return result;
}
