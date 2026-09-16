import type { NextRequest } from "next/server";

import { z } from "zod";

import { oauthJsonResponse } from "../../../../../lib/auth-api-http";
import { authApiOptionsResponse, lookupAuthApiClient, parseAuthApiPost } from "../../../../../lib/auth-api-route";
import { redeemExchangeCode } from "../../../../../lib/exchange";
import { issueSessionTokens } from "../../../../../lib/issue-session-tokens";
import { isRegisteredRedirectUri, redirectUrisEqual } from "../../../../../lib/oauth-redirect-uri";
import { InactiveProfileError } from "../../../../../lib/profiles";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  code: z.string().min(1),
  code_verifier: z.string().min(1),
  client_id: z.string().min(1),
  redirect_uri: z.string().min(1),
  client_secret: z.string().min(1).optional(),
});

export async function OPTIONS(request: NextRequest) {
  return authApiOptionsResponse(request);
}

export async function POST(request: NextRequest) {
  const parsed = await parseAuthApiPost(request, bodySchema);
  if (!parsed.ok) return parsed.response;

  const clientResult = await lookupAuthApiClient(parsed.data.client_id, parsed.data.client_secret, parsed.cors);
  if (!clientResult.ok) return clientResult.response;

  const { client } = clientResult;

  if (!isRegisteredRedirectUri(parsed.data.redirect_uri, client.redirectUris)) {
    return oauthJsonResponse({ error: "redirect_uri_not_allowed" }, 400, parsed.cors);
  }

  const redeem = await redeemExchangeCode({
    code: parsed.data.code,
    codeVerifier: parsed.data.code_verifier,
    clientId: client.clientId,
  });
  if (!redeem.ok) {
    return oauthJsonResponse({ error: "invalid_grant" }, 400, parsed.cors);
  }

  if (!redirectUrisEqual(parsed.data.redirect_uri, redeem.value.returnTo)) {
    return oauthJsonResponse({ error: "invalid_grant" }, 400, parsed.cors);
  }

  try {
    const tokens = await issueSessionTokens({
      profileId: redeem.value.profileId,
      orgId: redeem.value.orgId,
      clientId: client.clientId,
      requiresShortSession: client.requiresShortSession,
      withRefreshToken: client.type === "confidential",
    });

    return oauthJsonResponse(
      tokens.refreshToken
        ? { idToken: tokens.idToken, expiresAt: tokens.expiresAt, refreshToken: tokens.refreshToken }
        : { idToken: tokens.idToken, expiresAt: tokens.expiresAt },
      200,
      parsed.cors,
    );
  } catch (err) {
    if (err instanceof InactiveProfileError) {
      return oauthJsonResponse({ error: "invalid_grant" }, 400, parsed.cors);
    }
    throw err;
  }
}
