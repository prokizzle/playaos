// PlanLimitError now lives in @playa-os/db so the gate can be reused in
// services/api without depending on portal-only ActionError. The error
// class is duck-type-compatible — it carries `code: "PLAN_LIMIT"` and an
// `extra` payload like ActionError descendants — and `categorizeError` in
// withErrorHandling recognizes it without an instanceof relationship.
export { PlanLimitError } from "@playa-os/db/plan-limit-error";

import type { ErrorCode } from "./result";

/** Base class for all action errors */
export class ActionError extends Error {
  code: ErrorCode;
  extra?: Record<string, unknown>;

  constructor(message: string, code: ErrorCode, extra?: Record<string, unknown>) {
    super(message);
    this.name = "ActionError";
    this.code = code;
    this.extra = extra;
  }
}

/** User is not authenticated */
export class AuthError extends ActionError {
  static readonly PROFILE_NOT_FOUND = "Profile not found";

  static profileNotFound(): AuthError {
    return new AuthError(AuthError.PROFILE_NOT_FOUND);
  }

  constructor(message = "Not authenticated") {
    super(message, "AUTH_REQUIRED");
  }
}

/** User lacks permission for this action */
export class ForbiddenError extends ActionError {
  constructor(message = "Permission denied") {
    super(message, "FORBIDDEN");
  }
}

/**
 * A write to an archived event (ADR-128/132: archived events are read-only). A ForbiddenError, so
 * every `instanceof ForbiddenError` 403 mapping still applies; the distinct code lets a Result
 * consumer tell "read-only" apart from "not allowed".
 */
export class EventReadOnlyError extends ForbiddenError {
  static readonly MESSAGE = "This event is archived and read-only";

  /** `eventId`, when known, is carried as `extra.eventId` so an API adapter can report it. */
  constructor(eventId?: string) {
    super(EventReadOnlyError.MESSAGE);
    this.code = "EVENT_READ_ONLY";
    if (eventId) this.extra = { eventId };
  }
}

/** Resource not found */
export class NotFoundError extends ActionError {
  constructor(resource: string, id?: string) {
    super(id ? `${resource} not found: ${id}` : `${resource} not found`, "NOT_FOUND");
  }
}

/** Business rule violation (capacity, duplicates, etc.) */
export class ConflictError extends ActionError {
  constructor(message: string) {
    super(message, "CONFLICT");
  }
}

/**
 * A confirm that would take more seats than the event has (playa-0i3qp.11.59). Every organizer-facing
 * capacity refusal throws it: application approval, promote-to-active and the organizer's confirm.
 * A ConflictError, so every existing 409 mapping still applies; the distinct code lets a surface
 * offer the event waitlist instead. A full event never waitlists anyone silently.
 */
export class EventFullError extends ConflictError {
  static readonly MESSAGE =
    "This event is full. Free a confirmed seat, raise the event's capacity, or add them to the event waitlist.";

  constructor(details: { eventId: string; confirmed: number; capacity: number }) {
    super(EventFullError.MESSAGE);
    this.code = "EVENT_FULL";
    this.extra = { ...details };
  }
}

/** Input validation failed */
export class ValidationError extends ActionError {
  fields?: Record<string, string>;

  constructor(message: string, fields?: Record<string, string>) {
    super(message, "VALIDATION", fields ? { fields } : undefined);
    this.fields = fields;
  }
}
