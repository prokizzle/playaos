"use server";

import { requireAuth } from "@playa-os/portal-infra/errors/helpers";

import { buildSignedGoogleAuthUrl } from "./oauth-state";

/**
 * Generate a Google OAuth authorization URL with HMAC-signed state.
 * Must be called server-side so GOOGLE_CLIENT_SECRET isn't exposed to the client.
 *
 * URL/state construction lives in `./oauth-state` so it can be tested without
 * this function's authentication side-effect (PLA-502).
 */
export async function getSignedGoogleAuthUrl(opts: {
  scopes: string[];
  returnUrl: string;
  includeGrantedScopes?: boolean;
}): Promise<string> {
  const user = await requireAuth();

  return buildSignedGoogleAuthUrl(user.id, opts);
}
