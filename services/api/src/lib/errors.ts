/** Known error codes for programmatic handling */
export type ErrorCode =
  | "AUTH_REQUIRED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "PLAN_LIMIT"
  | "PAYMENT_UNAVAILABLE"
  | "RATE_LIMIT"
  | "DATABASE"
  | "UNKNOWN";

/** Base class for all API errors */
export class ApiError extends Error {
  constructor(
    message: string,
    public code: ErrorCode,
    public statusCode: number,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** User is not authenticated */
export class UnauthenticatedError extends ApiError {
  constructor(message = "Not authenticated") {
    super(message, "AUTH_REQUIRED", 401);
  }
}

/** User lacks permission for this action */
export class ForbiddenError extends ApiError {
  constructor(message = "Permission denied") {
    super(message, "FORBIDDEN", 403);
  }
}

/** Resource not found */
export class NotFoundError extends ApiError {
  constructor(resource: string, id?: string) {
    super(id ? `${resource} not found: ${id}` : `${resource} not found`, "NOT_FOUND", 404);
  }
}

/** Input validation failed */
export class ValidationError extends ApiError {
  constructor(
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message, "VALIDATION", 400, fields ? { fields } : undefined);
  }
}

/** Business rule violation (capacity, duplicates, etc.) */
export class ConflictError extends ApiError {
  constructor(message: string) {
    super(message, "CONFLICT", 409);
  }
}

/** Rate limit exceeded for the current plan tier (PLA-389). */
export class TooManyRequestsError extends ApiError {
  constructor(public retryAfterSeconds: number) {
    super("Too Many Requests", "RATE_LIMIT", 429, { retryAfter: retryAfterSeconds });
  }
}

export function isDatabaseConflictError(err: unknown): boolean {
  if (err !== null && typeof err === "object" && "code" in err && (err as { code: unknown }).code === "23505") {
    return true;
  }
  const message = err instanceof Error ? err.message : String(err);
  return message.includes("23505") || message.includes("duplicate") || message.includes("unique");
}
