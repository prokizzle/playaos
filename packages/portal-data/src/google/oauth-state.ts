import { getGoogleAuthUrl, signState } from "./config";
import type { GoogleOAuthState } from "./constants";

export interface OAuthUrlOptions {
  readonly scopes: readonly string[];
  readonly returnUrl: string;
  readonly includeGrantedScopes?: boolean;
}

/**
 * Pure helper that builds the OAuth state, signs it, and returns the final
 * Google authorization URL. Separated from `getSignedGoogleAuthUrl` so the
 * URL-construction logic can be tested without authentication side-effects
 * (PLA-502).
 *
 * Kept out of `actions.ts` because that file carries the `"use server"`
 * directive — Next.js requires every export from such a file to be an async
 * function, and this helper is intentionally synchronous.
 */
export function buildSignedGoogleAuthUrl(userId: string, opts: OAuthUrlOptions): string {
  const state: GoogleOAuthState = {
    userId,
    returnUrl: opts.returnUrl,
    // GoogleOAuthState.requestedScopes is a mutable string[]; copy so callers
    // can pass a readonly tuple (e.g. GOOGLE_CALENDAR_SCOPES) without a cast.
    requestedScopes: [...opts.scopes],
  };

  const signedState = signState(state);

  return getGoogleAuthUrl(signedState, opts.scopes, {
    includeGrantedScopes: opts.includeGrantedScopes,
  });
}
