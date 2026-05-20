export class AuthError extends Error {
  constructor(message = "Authentication required") {
    super(message);
    this.name = "AuthError";
  }
}

export class OrgContextError extends AuthError {
  constructor(message = "Organization context required") {
    super(message);
    this.name = "OrgContextError";
  }
}

export class ProfileNotFoundError extends AuthError {
  constructor(message = "Profile not found for this user") {
    super(message);
    this.name = "ProfileNotFoundError";
  }
}

// Re-export from @playa-os/shared so callers of @playa-os/auth still see the
// same symbol. Source-of-truth lives in shared (client-safe) to avoid pulling
// Clerk's server-only modules into client bundles via the auth index.
export { ForbiddenError } from "@playa-os/shared";
