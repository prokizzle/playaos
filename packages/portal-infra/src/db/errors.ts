// Postgres SQLSTATE 23505 = unique violation. Drizzle re-throws the underlying
// pg error; modern drivers attach `.code` but older paths only set the message,
// so check both. Used to detect that a unique-index INSERT raced — the row
// already exists.
const PG_UNIQUE_VIOLATION = "23505";

/** How far down an error's `cause` chain to look; Drizzle wraps once, a caller may wrap again. */
const MAX_CAUSE_DEPTH = 3;

/**
 * Drizzle (>= 0.44) throws `DrizzleQueryError("Failed query: …")` with the driver's error as
 * `cause`, so the SQLSTATE is never on the error a caller catches. Check the cause chain too.
 */
export function isUniqueViolation(err: unknown): boolean {
  return someInCauseChain(err, isUniqueViolationError);
}

/** Postgres SQLSTATE 40P01: this transaction was chosen as a deadlock victim and rolled back. */
const PG_DEADLOCK_DETECTED = "40P01";

/** True when the error, or one it wraps, is a deadlock abort. The transaction is safe to retry. */
export function isDeadlockDetected(err: unknown): boolean {
  return someInCauseChain(err, (candidate) => (candidate as { code?: unknown }).code === PG_DEADLOCK_DETECTED);
}

/** Postgres SQLSTATE 40001: a serializable or repeatable-read transaction lost a write race. */
const PG_SERIALIZATION_FAILURE = "40001";

/** True when the error, or one it wraps, is a serialization failure. The transaction is safe to retry. */
export function isSerializationFailure(err: unknown): boolean {
  return someInCauseChain(err, (candidate) => (candidate as { code?: unknown }).code === PG_SERIALIZATION_FAILURE);
}

/**
 * Shown when a write lost a lock race (ADR-001 amendment, playa-0i3qp.11.2.38). The transaction
 * rolled back whole, so running the same request again is safe.
 */
export const LOCK_CONFLICT_MESSAGE = "This was changed by another request at the same time. Try again.";

/**
 * True for a deadlock or serialization abort: a retryable conflict, not a server failure. Each error
 * boundary (withErrorHandling, the services/api error handler, apiErrorFromThrown) maps it to
 * CONFLICT / 409 with LOCK_CONFLICT_MESSAGE and a warning log line instead of a Sentry event.
 */
export function isLockConflict(err: unknown): boolean {
  return isDeadlockDetected(err) || isSerializationFailure(err);
}

function someInCauseChain(err: unknown, matches: (candidate: object) => boolean): boolean {
  let current: unknown = err;
  for (let depth = 0; depth <= MAX_CAUSE_DEPTH && typeof current === "object" && current !== null; depth++) {
    if (matches(current)) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

function isUniqueViolationError(err: object): boolean {
  const code = (err as { code?: unknown }).code;
  if (typeof code === "string" && code === PG_UNIQUE_VIOLATION) return true;

  // Also handle plain object errors carrying a string message — some test
  // doubles and non-Error wrappers (e.g. fetch error envelopes) don't extend
  // Error but still convey the duplicate-key signal in their message.
  const message = (err as { message?: unknown }).message;
  if (typeof message === "string") {
    return /duplicate key value/i.test(message) || message.includes(PG_UNIQUE_VIOLATION);
  }
  return false;
}
