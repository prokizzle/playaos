import { NextResponse } from "next/server";

import type { SupabaseClient } from "@supabase/supabase-js";

import { identifyFromDb } from "@/lib/analytics";
import {
  AUTH_REDIRECT_COOKIE_NAME,
  getLoginUrl,
  getRedirectPathForProfile,
  getValidExternalRedirectUrl,
  LOGIN_ERROR_AUTH_FAILED,
} from "@/lib/contracts/login-redirect";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { getAuthSignInSettings } from "@/lib/settings/auth-sign-in";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

function isExpectedAuthFlowError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const typed = error as { name?: string; message?: string };
  const name = typed.name;
  const message = typed.message ?? "";

  if (name === "AuthPKCECodeVerifierMissingError") {
    return true;
  }

  if (message.includes("Token has expired or is invalid") || message.includes("Token has expired")) {
    return true;
  }

  return false;
}

function clearRedirectCookie(response: NextResponse): NextResponse {
  response.cookies.set(AUTH_REDIRECT_COOKIE_NAME, "", { path: "/", maxAge: 0 });
  return response;
}

async function redirectBasedOnProfile(
  supabase: SupabaseClient<Database>,
  userId: string,
  origin: string,
  externalRedirect: string | null,
): Promise<NextResponse> {
  if (externalRedirect) {
    logInfo("External redirect found", { action: "authCallback", extra: { externalRedirect } });
    const response = NextResponse.redirect(externalRedirect);
    return clearRedirectCookie(response);
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, role, status, email, first_name, last_name, name, home_city, playa_name, phone, created_at")
    .eq("id", userId)
    .single();

  logInfo("Profile lookup", { action: "authCallback", extra: { userId, profile, error } });

  if (profile) {
    identifyFromDb(userId);
  }

  const path = getRedirectPathForProfile(profile ?? { role: null, status: null });
  const target = `${origin.replace(/\/$/, "")}${path}`;
  logInfo("Redirecting", { action: "authCallback", extra: { target } });
  return NextResponse.redirect(target);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const token_hash = searchParams.get("token_hash");
  const type = searchParams.get("type");

  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin;
  const loginErrorUrl = getLoginUrl(origin, LOGIN_ERROR_AUTH_FAILED);

  // Check for external redirect cookie (allowlist only - prevents open redirect)
  const externalRedirect = getValidExternalRedirectUrl(request.headers.get("cookie"));

  // Debug: log available cookies
  const cookieHeader = request.headers.get("cookie");
  logInfo("Cookies received", { action: "authCallback", extra: { cookies: cookieHeader?.substring(0, 200) } });
  logInfo("External redirect", { action: "authCallback", extra: { externalRedirect } });

  const supabase = await createClient();

  // Handle PKCE flow (magic link / recovery with token_hash)
  if (token_hash && type) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash,
      type: type as "magiclink" | "email" | "recovery",
    });

    if (error) {
      if (isExpectedAuthFlowError(error)) {
        logWarning((error as { message?: string }).message ?? "Auth flow error", {
          action: "authCallback.verifyOtp",
          extra: {
            errorName: (error as { name?: string }).name,
            errorMessage: (error as { message?: string }).message,
          },
        });
      } else {
        logError(error, {
          action: "authCallback.verifyOtp",
          extra: {
            errorName: (error as { name?: string }).name,
            errorMessage: (error as { message?: string }).message,
          },
        });
      }
      return NextResponse.redirect(loginErrorUrl);
    }

    // Password recovery: redirect to reset page instead of dashboard
    if (type === "recovery") {
      return NextResponse.redirect(`${origin.replace(/\/$/, "")}/auth/reset-password`);
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      return redirectBasedOnProfile(supabase, user.id, origin, externalRedirect);
    }

    return NextResponse.redirect(loginErrorUrl);
  }

  // Handle OAuth/code exchange flow
  if (code) {
    try {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);

      if (error) {
        if (isExpectedAuthFlowError(error)) {
          logWarning((error as { message?: string }).message ?? "Auth flow error", {
            action: "authCallback.exchangeCode",
            extra: {
              errorName: (error as { name?: string }).name,
              errorMessage: (error as { message?: string }).message,
            },
          });
        } else {
          logError(error, {
            action: "authCallback.exchangeCode",
            extra: {
              errorName: (error as { name?: string }).name,
              errorMessage: (error as { message?: string }).message,
            },
          });
        }
        return NextResponse.redirect(loginErrorUrl);
      }

      if (data.user) {
        const provider = (data.user as { identities?: { provider: string }[] }).identities?.[0]?.provider;
        if (provider === "google" || provider === "apple") {
          const settings = await getAuthSignInSettings();
          const allowed =
            (provider === "google" && settings.googleEnabled) || (provider === "apple" && settings.appleEnabled);
          if (!allowed) {
            await supabase.auth.signOut();
            logWarning("OAuth sign-in rejected: provider disabled", {
              action: "authCallback.exchangeCode",
              extra: { provider },
            });
            return NextResponse.redirect(loginErrorUrl);
          }
        }
        return redirectBasedOnProfile(supabase, data.user.id, origin, externalRedirect);
      }

      logError("Auth callback: no user returned after successful code exchange", {
        action: "authCallback.exchangeCode",
      });
      return NextResponse.redirect(loginErrorUrl);
    } catch (error) {
      if (isExpectedAuthFlowError(error)) {
        logWarning(error instanceof Error ? error.message : "Auth flow error", {
          action: "authCallback.exchangeCode.throw",
        });
      } else {
        logError(error, { action: "authCallback.exchangeCode.throw" });
      }
      return NextResponse.redirect(loginErrorUrl);
    }
  }

  logWarning("Auth callback reached without code or token_hash", {
    action: "authCallback",
    extra: { hasCode: !!code, hasTokenHash: !!token_hash, type },
  });
  return NextResponse.redirect(loginErrorUrl);
}
