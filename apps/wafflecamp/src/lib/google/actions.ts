"use server";

import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";

import { buildSignedGoogleAuthUrl, type OAuthUrlOptions } from "./oauth-state";

/**
 * Generate a Google OAuth authorization URL with HMAC-signed state.
 * Must be called server-side so GOOGLE_CLIENT_SECRET isn't exposed to the client.
 *
 * Thin auth wrapper; URL construction lives in `buildSignedGoogleAuthUrl`,
 * which is testable without auth/async machinery.
 */
export async function getSignedGoogleAuthUrl(opts: OAuthUrlOptions): Promise<Result<string>> {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      return buildSignedGoogleAuthUrl(user.id, opts);
    },
    {
      action: "getSignedGoogleAuthUrl",
      extra: {
        returnUrl: opts.returnUrl,
        scopes: opts.scopes,
        includeGrantedScopes: opts.includeGrantedScopes,
      },
    },
  );
}
