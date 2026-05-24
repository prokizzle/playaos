"use server";

import { getGoogleAuthUrl, signState } from "@playa-os/portal-data/google/config";
import type { GoogleOAuthState } from "@playa-os/portal-data/google/constants";
import { requireAuth } from "@playa-os/portal-infra/errors/helpers";

/**
 * Generate a Google OAuth authorization URL with HMAC-signed state.
 * Must be called server-side so GOOGLE_CLIENT_SECRET isn't exposed to the client.
 */
export async function getSignedGoogleAuthUrl(opts: {
  scopes: string[];
  returnUrl: string;
  includeGrantedScopes?: boolean;
}): Promise<string> {
  const user = await requireAuth();

  const state: GoogleOAuthState = {
    userId: user.id,
    returnUrl: opts.returnUrl,
    requestedScopes: opts.scopes,
  };

  const signedState = signState(state);

  return getGoogleAuthUrl(signedState, opts.scopes, {
    includeGrantedScopes: opts.includeGrantedScopes,
  });
}
