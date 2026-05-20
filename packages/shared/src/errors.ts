// Client-safe error classes shared across workspace packages.
// Living here (instead of @playa-os/auth) avoids dragging Clerk's
// server-only modules into client bundles via the auth package's index.

export class ForbiddenError extends Error {
  constructor(message = "Permission denied") {
    super(message);
    this.name = "ForbiddenError";
  }
}
