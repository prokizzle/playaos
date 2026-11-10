/** Known error codes for programmatic handling */
export type ErrorCode =
  | "AUTH_REQUIRED"
  | "FORBIDDEN"
  | "NOT_PARTICIPANT"
  | "NOT_FOUND"
  | "PARTICIPATION_NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "EVENT_REQUIRED"
  | "EVENT_READ_ONLY"
  | "EVENT_FULL"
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

/** The member does not participate in the event an event-tagged resource belongs to (ADR-132). */
export class NotParticipantError extends ApiError {
  constructor(message = "Member is not a participant of this shift's event") {
    super(message, "NOT_PARTICIPANT", 403);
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

/** A candidate event an ambiguous year-only request could mean (ADR-132). */
export interface EventCandidate {
  id: string;
  name: string;
  slug: string;
  startDate: string | null;
  endDate: string | null;
}

/** A year-only request matched more than one org event; the caller must send an eventId (ADR-132). */
export class EventRequiredError extends ApiError {
  constructor(
    public readonly year: number,
    public readonly candidates: EventCandidate[],
    message = `Year ${year} matches more than one event; specify eventId`,
  ) {
    super(message, "EVENT_REQUIRED", 409, { year, candidates });
  }
}

/**
 * A write to an archived event (ADR-128/132: archived events are read-only). 403 like FORBIDDEN, with
 * its own code so a client can tell "read-only" apart from "not allowed". The embed surface reports
 * the code as lowercase `event_read_only` (see `errorHandler`).
 */
export class EventReadOnlyError extends ApiError {
  static readonly MESSAGE = "This event is archived and read-only";

  constructor(message: string = EventReadOnlyError.MESSAGE, eventId?: string) {
    super(message, "EVENT_READ_ONLY", 403, eventId ? { eventId } : undefined);
  }
}

/**
 * A write that would confirm a seat its event does not have (playa-0i3qp.11.59). 409 with its own code,
 * unlike a retryable CONFLICT: retrying fails until a seat frees, the capacity rises, or the member is
 * waitlisted instead. `details` carries the domain's `{ eventId, confirmed, capacity }` when known.
 */
export class EventFullError extends ApiError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, "EVENT_FULL", 409, details);
  }
}

/** Rate limit exceeded for the current plan tier (PLA-389). */
export class TooManyRequestsError extends ApiError {
  constructor(public retryAfterSeconds: number) {
    super("Too Many Requests", "RATE_LIMIT", 429, { retryAfter: retryAfterSeconds });
  }
}

export function isDatabaseConflictError(err: unknown): boolean {
  return err !== null && typeof err === "object" && "code" in err && (err as { code: unknown }).code === "23505";
}
