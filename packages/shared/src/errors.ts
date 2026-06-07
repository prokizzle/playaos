// Client-safe error classes shared across workspace packages.
// Living here (instead of @playa-os/auth) avoids dragging server-only
// auth modules into client bundles via the auth package's index.
//
// Duck-type compatible with withErrorHandling's categorizeError: these
// carry a `code` field matching a known ErrorCode without extending the
// portal-only ActionError class. Same pattern as PlanLimitError in
// @playa-os/db. See ADR-016.

export class ForbiddenError extends Error {
  readonly code = "FORBIDDEN" as const;

  constructor(message = "Permission denied") {
    super(message);
    this.name = "ForbiddenError";
  }
}
