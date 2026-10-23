import { ValidationError } from "@/lib/errors/errors";
import { getGoogleAuthUrl, signState } from "@/lib/google/config";
import { ALLOWED_GOOGLE_SCOPES, type GoogleOAuthState } from "@/lib/google/constants";

export interface OAuthUrlOptions {
  readonly scopes: readonly string[];
  readonly returnUrl: string;
  readonly includeGrantedScopes?: boolean;
}

/**
 * Pure helper that builds the OAuth state, signs it, and returns the final
 * Google authorization URL. Separated from `getSignedGoogleAuthUrl` so the
 * url-construction logic can be tested without authentication side-effects
 * (and without the property-based-test machinery that previously made the
 * test file slow and CI-flaky).
 *
 * See docs/adr/0003-oauth-url-construction-outside-server-actions.md.
 *
 * Kept out of `actions.ts` because that file uses the "use server"
 * directive — Next.js requires every export from such a file to be an async
 * function, but this helper is intentionally synchronous.
 */
export function buildSignedGoogleAuthUrl(userId: string, opts: OAuthUrlOptions): string {
  const unknown = opts.scopes.filter((s) => !ALLOWED_GOOGLE_SCOPES.has(s));
  if (unknown.length > 0) {
    throw new ValidationError(`Unknown Google OAuth scope(s): ${unknown.join(", ")}`);
  }

  const state: GoogleOAuthState = {
    userId,
    returnUrl: opts.returnUrl,
    requestedScopes: opts.scopes,
  };

  const signedState = signState(state);

  return getGoogleAuthUrl(signedState, opts.scopes, {
    includeGrantedScopes: opts.includeGrantedScopes,
  });
}
