import type { NextRequest } from "next/server";

import { z } from "zod";

import { oauthJsonResponse } from "../../../../../lib/auth-api-http";
import { authApiOptionsResponse, lookupAuthApiClient, parseAuthApiPost } from "../../../../../lib/auth-api-route";
import { issueSessionTokens } from "../../../../../lib/issue-session-tokens";
import { InactiveProfileError } from "../../../../../lib/profiles";
import { redeemRefreshToken } from "../../../../../lib/refresh";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  refresh_token: z.string().min(1),
  client_id: z.string().min(1),
  client_secret: z.string().min(1),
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

  const redeem = await redeemRefreshToken({
    rawToken: parsed.data.refresh_token,
    clientId: client.clientId,
  });
  if (!redeem.ok) {
    return oauthJsonResponse({ error: "invalid_grant" }, 400, parsed.cors);
  }

  try {
    const tokens = await issueSessionTokens({
      profileId: redeem.value.profileId,
      orgId: redeem.value.orgId,
      clientId: client.clientId,
      requiresShortSession: client.requiresShortSession,
      withRefreshToken: true,
      refreshParentId: redeem.value.id,
    });

    return oauthJsonResponse(
      { idToken: tokens.idToken, expiresAt: tokens.expiresAt, refreshToken: tokens.refreshToken },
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
