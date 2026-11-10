// Single source of truth for the known error codes. Tuple form so we can
// derive both the type union (compile-time) and a runtime Set for the
// duck-typed external-error categorization in handler.ts — no manual
// keep-in-sync comment can drift.
export const ERROR_CODES = [
  "AUTH_REQUIRED",
  "FORBIDDEN",
  "EVENT_READ_ONLY",
  "EVENT_FULL",
  "NOT_FOUND",
  "VALIDATION",
  "CONFLICT",
  "PLAN_LIMIT",
  "DATABASE",
  "UNKNOWN",
] as const;

/** Known error codes for programmatic handling */
export type ErrorCode = (typeof ERROR_CODES)[number];

/** Success case - includes data payload */
export type Success<T> = { success: true; data: T };

/** Failure case - includes error message and optional code */
export type Failure = { success: false; error: string; code: ErrorCode };

/** Discriminated union for action results */
export type Result<T = void> = Success<T> | Failure;

/** Extract the success payload type from Result<T> */
export type ResultData<R> = R extends Result<infer T> ? T : never;

/** Type guard: narrows Result<T> to Success<T> */
export function isOk<T>(result: Result<T>): result is Success<T> {
  return result.success === true;
}

/** Type guard: narrows Result<T> to Failure */
export function isErr<T>(result: Result<T>): result is Failure {
  return result.success === false;
}

/** Helper to create success result */
export const ok = <T>(data: T): Success<T> => ({ success: true, data });

/** Helper to create failure result */
export const err = (error: string, code: ErrorCode = "UNKNOWN"): Failure => ({
  success: false,
  error,
  code,
});
