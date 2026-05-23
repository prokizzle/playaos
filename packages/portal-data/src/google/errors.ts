// Typed errors for Google OAuth operations

/**
 * Error codes for Google OAuth flows.
 * - NOT_CONNECTED: User has no Google tokens (never connected or were deleted).
 * - TOKEN_EXPIRED: Token is expired and refresh was not attempted or failed.
 * - REFRESH_FAILED: Token refresh failed for reasons other than invalid_grant.
 * - INVALID_GRANT: Refresh token revoked or invalid; caller should delete stored tokens.
 * - EXCHANGE_FAILED: Authorization code exchange failed (e.g. code already used, wrong redirect_uri).
 */
export type GoogleErrorCode =
  | "NOT_CONNECTED"
  | "TOKEN_EXPIRED"
  | "REFRESH_FAILED"
  | "INVALID_GRANT"
  | "EXCHANGE_FAILED";

export class GoogleAuthError extends Error {
  code: GoogleErrorCode;
  override cause?: unknown;

  constructor(message: string, code: GoogleErrorCode, cause?: unknown) {
    super(message);
    this.name = "GoogleAuthError";
    this.code = code;
    this.cause = cause;
  }
}
