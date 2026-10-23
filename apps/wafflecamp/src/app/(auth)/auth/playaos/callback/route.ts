import { type NextRequest, NextResponse } from "next/server";

import { resolveAuthDestination } from "@/lib/auth/resolve-destination";
import {
  AUTH_REDIRECT_COOKIE_NAME,
  getLoginUrl,
  getValidRedirectUrl,
  LOGIN_ERROR_ACCESS_DENIED,
  LOGIN_ERROR_AUTH_FAILED,
  LOGIN_ERROR_AUTH_RESTART,
} from "@/lib/contracts/login-redirect";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { getPlayaosOAuthConfig } from "@/lib/playaos/env";
import { globalBackend } from "@/lib/playaos/flag";
import { safeEqual } from "@/lib/playaos/oauth/pkce";
import {
  openTransaction,
  type PlayaosSession,
  SESSION_COOKIE_OPTIONS,
  sessionCookieWrites,
  TRANSACTION_COOKIE_NAME,
  TRANSACTION_COOKIE_PATH,
} from "@/lib/playaos/oauth/session-cookie";
import { exchangeCode } from "@/lib/playaos/oauth/token-endpoint";
import { getProxyMemberProfile } from "@/lib/playaos/proxy-member";

/** `sub` of a token we just received from the token endpoint, for logging only. */
function tokenSubject(accessToken: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8"));
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

/**
 * Post-sign-in destination, in ADR-102 step 6 order: a valid `auth_redirect`
 * cookie (cross-app redirects such as camp-list), then the `next` path carried
 * through the transaction, then the member's role and status from PlayaOS
 * `GET /members/me`, as the legacy callback does under `playaos`.
 */
async function destination(
  request: NextRequest,
  appOrigin: string,
  next: string | null,
  session: PlayaosSession,
): Promise<{ target: string; fromCookie: boolean }> {
  const cookieRedirect = getValidRedirectUrl(request.headers.get("cookie"));
  if (cookieRedirect) {
    const target = cookieRedirect.startsWith("/") ? `${appOrigin}${cookieRedirect}` : cookieRedirect;
    return { target, fromCookie: true };
  }
  if (next) {
    return { target: `${appOrigin}${next}`, fromCookie: false };
  }

  const userId = tokenSubject(session.accessToken) ?? "";
  let profile: Awaited<ReturnType<typeof getProxyMemberProfile>> = null;
  try {
    profile = await getProxyMemberProfile(session.accessToken);
  } catch (error) {
    logError(error, { action: "playaosAuth.callback.profile", userId });
  }
  logInfo("Profile lookup", {
    action: "playaosAuth.callback",
    extra: { userId, role: profile?.role ?? null, status: profile?.status ?? null, hasProfile: profile !== null },
  });
  const path = await resolveAuthDestination(null, { userId, profile, checkLegacyApplications: false });
  return { target: `${appOrigin}${path}`, fromCookie: false };
}

/**
 * PlayaOS OAuth callback (ADR-102 steps 5-6). The transaction cookie is
 * deleted on every outcome, so `state` is single-use; a missing transaction or
 * a mismatched `state` is rejected before the token endpoint is contacted.
 */
export async function GET(request: NextRequest) {
  if (globalBackend() !== "playaos") {
    return new NextResponse(null, { status: 404 });
  }

  const params = request.nextUrl.searchParams;
  const transaction = openTransaction(request.cookies.get(TRANSACTION_COOKIE_NAME)?.value);
  let appOrigin = request.nextUrl.origin;

  const finish = (response: NextResponse): NextResponse => {
    response.cookies.set(TRANSACTION_COOKIE_NAME, "", { path: TRANSACTION_COOKIE_PATH, maxAge: 0 });
    return response;
  };
  const toLogin = (error: string): NextResponse => finish(NextResponse.redirect(getLoginUrl(appOrigin, error)));

  try {
    appOrigin = new URL(getPlayaosOAuthConfig().redirectUri).origin;
  } catch (error) {
    logError(error, { action: "playaosAuth.callback" });
    return toLogin(LOGIN_ERROR_AUTH_FAILED);
  }

  // Validate the transaction and `state` before acting on anything else, the
  // `error` branch included: otherwise a forged `?error=access_denied` link
  // could clear a user's in-progress transaction and cancel their sign-in.
  const state = params.get("state");
  if (!transaction) {
    // Expired (10 min), cookies cleared, or finished in another browser.
    logWarning("PlayaOS callback without a transaction", { action: "playaosAuth.callback" });
    return toLogin(LOGIN_ERROR_AUTH_RESTART);
  }
  if (!state || !safeEqual(state, transaction.state)) {
    logWarning("PlayaOS callback state mismatch", {
      action: "playaosAuth.callback",
      extra: { hasState: Boolean(state), hasError: params.has("error") },
    });
    // Leave the transaction cookie alone: this request did not prove it belongs to the flow.
    return NextResponse.redirect(getLoginUrl(appOrigin, LOGIN_ERROR_AUTH_FAILED));
  }

  const oauthError = params.get("error");
  if (oauthError) {
    logWarning("PlayaOS authorization returned an error", {
      action: "playaosAuth.callback",
      extra: { error: oauthError, description: params.get("error_description") },
    });
    return toLogin(oauthError === "access_denied" ? LOGIN_ERROR_ACCESS_DENIED : LOGIN_ERROR_AUTH_FAILED);
  }

  const code = params.get("code");
  if (!code) {
    logWarning("PlayaOS callback without a code", { action: "playaosAuth.callback" });
    return toLogin(LOGIN_ERROR_AUTH_FAILED);
  }

  let session: PlayaosSession;
  try {
    session = await exchangeCode(code, transaction.codeVerifier);
  } catch (error) {
    logError(error, { action: "playaosAuth.callback.exchangeCode" });
    return toLogin(LOGIN_ERROR_AUTH_FAILED);
  }

  const { target, fromCookie } = await destination(request, appOrigin, transaction.next, session);
  logInfo("Redirecting", { action: "playaosAuth.callback", extra: { target } });

  const response = finish(NextResponse.redirect(target));
  for (const { name, value, maxAge } of sessionCookieWrites(session, request.cookies.getAll())) {
    response.cookies.set(name, value, { ...SESSION_COOKIE_OPTIONS, maxAge });
  }
  if (fromCookie) {
    response.cookies.set(AUTH_REDIRECT_COOKIE_NAME, "", { path: "/", maxAge: 0 });
  }
  return response;
}
