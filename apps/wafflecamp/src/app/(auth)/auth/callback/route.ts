import { NextResponse } from "next/server";

import type { SupabaseClient, User } from "@supabase/supabase-js";

import { identifyFromDb } from "@/lib/analytics";
import { resolveAuthDestination } from "@/lib/auth/resolve-destination";
import {
  AUTH_FLOW_APPLY,
  AUTH_FLOW_METADATA_KEY,
  AUTH_REDIRECT_COOKIE_NAME,
  getLoginUrl,
  getValidRedirectUrl,
  LOGIN_ERROR_AUTH_EXPIRED,
  LOGIN_ERROR_AUTH_FAILED,
  LOGIN_ERROR_AUTH_RESTART,
} from "@/lib/contracts/login-redirect";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { globalBackend } from "@/lib/playaos/flag";
import { getProxyMemberProfile, type ProxyMemberProfile } from "@/lib/playaos/proxy-member";
import {
  applySessionNoStore,
  createSupabaseCacheHeaders,
  type SupabaseCacheHeaders,
} from "@/lib/supabase/cache-headers";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

/** True when the user was created via the application funnel (stamped in user_metadata). */
function isApplyFlowUser(user: Pick<User, "user_metadata">): boolean {
  return user.user_metadata?.[AUTH_FLOW_METADATA_KEY] === AUTH_FLOW_APPLY;
}

type ExpectedAuthFlowErrorReason = "expired" | "missing_verifier";

function getExpectedAuthFlowErrorReason(error: unknown): ExpectedAuthFlowErrorReason | null {
  if (!error || typeof error !== "object") {
    return null;
  }

  // Supabase auth error shape can vary by @supabase/supabase-js version; revisit these code/name/message
  // patterns when upgrading the SDK.
  const typed = error as { code?: string; name?: string; message?: string };
  const name = typed.name;
  const message = typed.message ?? "";
  const code = typeof typed.code === "string" ? typed.code.toLowerCase() : "";
  const normalizedMessage = message.toLowerCase();

  if (
    name === "AuthPKCECodeVerifierMissingError" ||
    normalizedMessage.includes("both auth code and code verifier should be non-empty")
  ) {
    return "missing_verifier";
  }

  if (
    code === "otp_expired" ||
    code === "flow_state_expired" ||
    code === "flow_state_not_found" ||
    code === "bad_code_verifier" ||
    normalizedMessage.includes("token has expired") ||
    normalizedMessage.includes("email link is invalid or has expired") ||
    normalizedMessage.includes("flow state has expired") ||
    normalizedMessage.includes("invalid flow state")
  ) {
    return "expired";
  }

  return null;
}

function getLoginErrorForExpectedAuthFlowError(error: unknown): string {
  const reason = getExpectedAuthFlowErrorReason(error);
  if (reason === "expired") return LOGIN_ERROR_AUTH_EXPIRED;
  // missing_verifier = PKCE code verifier lost (link opened in a different browser/device). Surface
  // a specific message so the user reopens the link in the same browser, not a generic "try again".
  if (reason === "missing_verifier") return LOGIN_ERROR_AUTH_RESTART;
  return LOGIN_ERROR_AUTH_FAILED;
}

/**
 * Log an auth-flow failure with the right severity for Sentry visibility.
 *
 * - `expired` (old/used link) and `missing_verifier` (cross-device / cleared storage PKCE)
 *   are expected user behaviour → Axiom-only warning, no Sentry noise (WAFFLES-ADMIN-8D).
 * - Unexpected errors → logError, which captures to Sentry in production.
 */
function logAuthFlowError(error: unknown, action: string): void {
  const expectedReason = getExpectedAuthFlowErrorReason(error);
  const extra = {
    errorName: (error as { name?: string }).name,
    errorMessage: (error as { message?: string }).message,
    expectedReason,
  };

  if (expectedReason === "expired" || expectedReason === "missing_verifier") {
    logWarning((error as { message?: string }).message ?? "Auth flow error", { action, extra });
    return;
  }

  logError(error, { action, extra });
}

function clearRedirectCookie(response: NextResponse): NextResponse {
  response.cookies.set(AUTH_REDIRECT_COOKIE_NAME, "", { path: "/", maxAge: 0 });
  return response;
}

/**
 * Under `PLAYAOS_BACKEND=playaos` the post-sign-in role/status comes from PlayaOS
 * `GET /members/me`, bound to the session just established, never from the legacy
 * `profiles` table. A PlayaOS failure is logged and treated as no profile.
 */
async function lookupPlayaosProfile(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<ProxyMemberProfile | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  try {
    return await getProxyMemberProfile(session?.access_token ?? "");
  } catch (error) {
    logError(error, { action: "authCallback.playaosProfile", userId });
    return null;
  }
}

async function redirectBasedOnProfile(
  supabase: SupabaseClient<Database>,
  userId: string,
  origin: string,
  cookieRedirect: string | null,
  isApplyFlow: boolean,
): Promise<NextResponse> {
  if (cookieRedirect) {
    const target = cookieRedirect.startsWith("/") ? `${origin.replace(/\/$/, "")}${cookieRedirect}` : cookieRedirect;
    logInfo("Cookie redirect found", { action: "authCallback", extra: { target } });
    const response = NextResponse.redirect(target);
    return clearRedirectCookie(response);
  }

  if (globalBackend() === "playaos") {
    const profile = await lookupPlayaosProfile(supabase, userId);
    logInfo("Profile lookup", {
      action: "authCallback",
      extra: { userId, role: profile?.role ?? null, status: profile?.status ?? null, hasProfile: profile !== null },
    });
    const path = await resolveAuthDestination(supabase, {
      userId,
      profile,
      isApplyFlow,
      checkLegacyApplications: false,
    });
    const target = `${origin.replace(/\/$/, "")}${path}`;
    logInfo("Redirecting", { action: "authCallback", extra: { target } });
    return NextResponse.redirect(target);
  }

  // Only role/status are needed (for resolveAuthDestination + the redacted log); identifyFromDb
  // fetches its own data by userId. Avoid pulling PII (email/name/phone/home_city/playa_name).
  const { data: profile, error } = await supabase.from("profiles").select("role, status").eq("id", userId).single();

  // Log only non-PII fields — the selected profile carries email/name/phone/home_city/playa_name.
  logInfo("Profile lookup", {
    action: "authCallback",
    extra: {
      userId,
      role: profile?.role ?? null,
      status: profile?.status ?? null,
      hasProfile: profile !== null,
      error,
    },
  });

  if (profile) {
    identifyFromDb(userId);
  }

  const path = await resolveAuthDestination(supabase, { userId, profile, isApplyFlow });
  const target = `${origin.replace(/\/$/, "")}${path}`;
  logInfo("Redirecting", { action: "authCallback", extra: { target } });
  return NextResponse.redirect(target);
}

// Every response here sets or depends on the new session cookies, so none may sit in a shared cache
// (playa-0i3qp.11.92). The library's cache headers ride along when it wrote cookies.
export async function GET(request: Request): Promise<NextResponse> {
  const cacheHeaders = createSupabaseCacheHeaders();
  const response = await handleCallback(request, cacheHeaders);
  return applySessionNoStore(cacheHeaders.applyTo(response));
}

async function handleCallback(request: Request, cacheHeaders: SupabaseCacheHeaders): Promise<NextResponse> {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const token_hash = searchParams.get("token_hash");
  const type = searchParams.get("type");

  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin;
  const loginErrorUrl = getLoginUrl(origin, LOGIN_ERROR_AUTH_FAILED);

  // Check for redirect cookie (external URL or internal relative path — allowlist only)
  const externalRedirect = getValidRedirectUrl(request.headers.get("cookie"));

  // Debug: log available cookies
  const cookieHeader = request.headers.get("cookie");
  logInfo("Cookies received", { action: "authCallback", extra: { cookies: cookieHeader?.substring(0, 200) } });
  logInfo("External redirect", { action: "authCallback", extra: { externalRedirect } });

  const supabase = await createClient({ cacheHeaders });

  // Handle PKCE flow (magic link / recovery with token_hash)
  if (token_hash && type) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash,
      type: type as "magiclink" | "email" | "recovery",
    });

    if (error) {
      logAuthFlowError(error, "authCallback.verifyOtp");
      return NextResponse.redirect(getLoginUrl(origin, getLoginErrorForExpectedAuthFlowError(error)));
    }

    // Password recovery: redirect to reset page instead of dashboard
    if (type === "recovery") {
      return NextResponse.redirect(`${origin.replace(/\/$/, "")}/auth/reset-password`);
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      return redirectBasedOnProfile(supabase, user.id, origin, externalRedirect, isApplyFlowUser(user));
    }

    return NextResponse.redirect(loginErrorUrl);
  }

  // Handle OAuth/code exchange flow
  if (code) {
    try {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);

      if (error) {
        logAuthFlowError(error, "authCallback.exchangeCode");
        return NextResponse.redirect(getLoginUrl(origin, getLoginErrorForExpectedAuthFlowError(error)));
      }

      if (data.user) {
        // Detect password recovery flow: Supabase PKCE consumes `type=recovery`
        // before redirecting here with just a `code`, so we check recovery_sent_at.
        const recoverySentAt = data.user.recovery_sent_at;
        if (recoverySentAt) {
          const recoveryAge = Date.now() - new Date(recoverySentAt).getTime();
          // If recovery was requested within the last 10 minutes, redirect to reset page
          if (recoveryAge < 10 * 60 * 1000) {
            logInfo("Recovery flow detected via code exchange, redirecting to reset-password", {
              action: "authCallback.exchangeCode",
              extra: { recoverySentAt, recoveryAge },
            });
            return NextResponse.redirect(`${origin.replace(/\/$/, "")}/auth/reset-password`);
          }
        }

        return redirectBasedOnProfile(supabase, data.user.id, origin, externalRedirect, isApplyFlowUser(data.user));
      }

      logError("Auth callback: no user returned after successful code exchange", {
        action: "authCallback.exchangeCode",
      });
      return NextResponse.redirect(loginErrorUrl);
    } catch (error) {
      logAuthFlowError(error, "authCallback.exchangeCode.throw");
      return NextResponse.redirect(getLoginUrl(origin, getLoginErrorForExpectedAuthFlowError(error)));
    }
  }

  logWarning("Auth callback reached without code or token_hash", {
    action: "authCallback",
    extra: { hasCode: !!code, hasTokenHash: !!token_hash, type },
  });
  return NextResponse.redirect(loginErrorUrl);
}
