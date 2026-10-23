import { type NextRequest, NextResponse } from "next/server";

import { getLoginUrl, LOGIN_ERROR_AUTH_FAILED } from "@/lib/contracts/login-redirect";
import { logError } from "@/lib/errors/logger";
import { getPlayaosOAuthConfig } from "@/lib/playaos/env";
import { globalBackend } from "@/lib/playaos/flag";
import { sanitizeNextPath } from "@/lib/playaos/oauth/next-path";
import { codeChallengeS256, createCodeVerifier, createState } from "@/lib/playaos/oauth/pkce";
import {
  sealTransaction,
  TRANSACTION_COOKIE_NAME,
  TRANSACTION_COOKIE_OPTIONS,
} from "@/lib/playaos/oauth/session-cookie";

/**
 * Start PlayaOS sign-in (ADR-102 step 2): mint `state` and a PKCE verifier,
 * seal them with the validated `next` path into a 10-minute transaction
 * cookie, and send the browser to PlayaOS's authorize endpoint.
 */
export async function GET(request: NextRequest) {
  if (globalBackend() !== "playaos") {
    return new NextResponse(null, { status: 404 });
  }

  try {
    const config = getPlayaosOAuthConfig();
    const appOrigin = new URL(config.redirectUri).origin;
    const state = createState();
    const codeVerifier = createCodeVerifier();
    const next = sanitizeNextPath(request.nextUrl.searchParams.get("next"), appOrigin);
    const sealed = sealTransaction({ state, codeVerifier, next, createdAt: Math.floor(Date.now() / 1000) });

    const authorize = new URL(`${config.authUrl}/oauth/authorize`);
    authorize.search = new URLSearchParams({
      response_type: "code",
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      scope: "openid profile email",
      code_challenge: codeChallengeS256(codeVerifier),
      code_challenge_method: "S256",
      state,
    }).toString();

    const response = NextResponse.redirect(authorize);
    response.cookies.set(TRANSACTION_COOKIE_NAME, sealed, TRANSACTION_COOKIE_OPTIONS);
    return response;
  } catch (error) {
    // Missing or invalid OAuth env: a config error, so it goes to Sentry.
    logError(error, { action: "playaosAuth.start" });
    return NextResponse.redirect(getLoginUrl(request.nextUrl.origin, LOGIN_ERROR_AUTH_FAILED));
  }
}
