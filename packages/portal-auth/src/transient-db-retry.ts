const TRANSIENT_DB_MESSAGE_FRAGMENTS = [
  "db_connection_closed",
  "failed to connect to database",
  "connection terminated unexpectedly",
  "connection closed",
  "terminating connection",
];

/**
 * PostgreSQL / PostgREST codes that mean infrastructure failure, not an app bug
 * (waffles-admin #607 / PLA-1234):
 * - "57014" — statement timeout
 * - "PGRST002" — PostgREST could not reload its schema cache
 */
const TRANSIENT_DB_ERROR_CODES = new Set(["57014", "PGRST002"]);

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return "";
}

function errorCodes(error: unknown): string[] {
  const codes: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && code.length > 0) codes.push(code);
    current = (current as { cause?: unknown }).cause;
  }
  return codes;
}

export function isTransientDbConnectionError(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return TRANSIENT_DB_MESSAGE_FRAGMENTS.some((fragment) => message.includes(fragment));
}

/**
 * True when the failure is a temporary database outage (timeout / schema cache)
 * rather than a row-level application error. Cron handlers should abort the run
 * and let the outer job logger emit one Sentry event instead of one per row.
 */
export function isTransientDatabaseError(error: unknown): boolean {
  return errorCodes(error).some((code) => TRANSIENT_DB_ERROR_CODES.has(code));
}

/** Abort scheduled work on either coded DB outages or connection drops. */
export function shouldAbortJobOnTransientDbError(error: unknown): boolean {
  return isTransientDatabaseError(error) || isTransientDbConnectionError(error);
}

export async function withTransientDbRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!isTransientDbConnectionError(error)) throw error;
    return await run();
  }
}
