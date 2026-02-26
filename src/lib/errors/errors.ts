import type { ErrorCode } from "./result";

/** Base class for all action errors */
export class ActionError extends Error {
  constructor(
    message: string,
    public code: ErrorCode,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ActionError";
  }
}

/** User is not authenticated */
export class AuthError extends ActionError {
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

/** Input validation failed */
export class ValidationError extends ActionError {
  constructor(
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message, "VALIDATION", fields ? { fields } : undefined);
  }
}
