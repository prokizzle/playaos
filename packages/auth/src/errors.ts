/**
 * Base auth error. All auth-specific errors extend this.
 */
export class AuthError extends Error {
  public readonly code: string;

  constructor(message = "Authentication required", code = "AUTH_ERROR") {
    super(message);
    this.name = "AuthError";
    this.code = code;
  }
}

/**
 * Thrown when a JWT has expired and cannot be refreshed.
 */
export class SessionExpiredError extends AuthError {
  constructor(message = "Session expired — please sign in again") {
    super(message, "SESSION_EXPIRED");
    this.name = "SessionExpiredError";
  }
}

/**
 * Thrown when a JWT signature is invalid or the token is malformed.
 */
export class InvalidTokenError extends AuthError {
  constructor(message = "Invalid authentication token") {
    super(message, "INVALID_TOKEN");
    this.name = "InvalidTokenError";
  }
}

/**
 * Thrown when org context cannot be resolved (missing subdomain, org not found, etc.).
 */
export class OrgContextError extends AuthError {
  constructor(message = "Organization context required") {
    super(message, "ORG_CONTEXT_ERROR");
    this.name = "OrgContextError";
  }
}

/**
 * Thrown when a profile is not found for the authenticated user in the resolved org.
 */
export class ProfileNotFoundError extends AuthError {
  constructor(message = "Profile not found in this organization") {
    super(message, "PROFILE_NOT_FOUND");
    this.name = "ProfileNotFoundError";
  }
}
