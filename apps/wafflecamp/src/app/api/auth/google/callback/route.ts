import { type NextRequest, NextResponse } from "next/server";

import { addMinutes } from "date-fns";

import { invalidate } from "@/lib/cache/invalidate";
import { logError } from "@/lib/errors/logger";
import { exchangeCodeForTokens, verifyState } from "@/lib/google/config";
import { GOOGLE_AUTH_CALLBACK_PATH, GOOGLE_CALENDAR_SCOPES } from "@/lib/google/constants";
import { GoogleAuthError } from "@/lib/google/errors";
import { checkRateLimit } from "@/lib/google/rate-limit";
import { getGoogleTokens, upsertGoogleTokens } from "@/lib/google/tokens";
import { hiddenUnderPlayaos } from "@/lib/playaos/dispositions";
import { getProfileById, isAdminLevelRole, PROFILE_FIELDS } from "@/lib/queries";
import { createServiceClient } from "@/lib/supabase/server";

const DEFAULT_RETURN_URL = "/admin/settings/scheduling";

/** Resolve the public-facing app origin (Caddy SSL proxy → Next.js). */
function getAppOrigin(request: NextRequest): string {
  return process.env.NEXT_PUBLIC_APP_URL ?? request.nextUrl.origin;
}

export async function GET(request: NextRequest) {
  const hidden = hiddenUnderPlayaos();
  if (hidden) return hidden;
  // Rate limit by IP
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown";
  if (!checkRateLimit(ip)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get("code");
  const stateRaw = searchParams.get("state");
  const error = searchParams.get("error");

  const appOrigin = getAppOrigin(request);

  // Handle OAuth errors from Google (e.g. user denied consent)
  if (error) {
    return NextResponse.redirect(new URL(`${DEFAULT_RETURN_URL}?error=auth_failed`, appOrigin));
  }

  if (!code || !stateRaw) {
    return NextResponse.redirect(new URL(`${DEFAULT_RETURN_URL}?error=missing_params`, appOrigin));
  }

  // Verify HMAC-signed state — reject forged/tampered state
  const state = verifyState(stateRaw);
  if (!state) {
    return NextResponse.redirect(new URL(`${DEFAULT_RETURN_URL}?error=auth_failed`, appOrigin));
  }

  try {
    const supabase = createServiceClient();

    // Check user exists and is admin
    const { data: profile } = await getProfileById(supabase, state.userId, PROFILE_FIELDS.forRole);

    if (!isAdminLevelRole(profile?.role)) {
      return NextResponse.redirect(new URL(`${state.returnUrl}?error=unauthorized`, appOrigin));
    }

    // Exchange code for tokens (use public app origin to match what was sent to Google)
    const redirectUri = `${appOrigin}${GOOGLE_AUTH_CALLBACK_PATH}`;
    const tokens = await exchangeCodeForTokens(code, redirectUri);
    const expiresAt = addMinutes(new Date(), Math.floor(tokens.expires_in / 60) - 5);

    // Google returns actually granted scopes in the response (space-separated)
    const grantedScopes = tokens.scope ? tokens.scope.split(" ") : state.requestedScopes;

    // Merge with any previously stored scopes
    const existing = await getGoogleTokens(supabase, state.userId);
    const mergedScopes = [...new Set([...(existing?.granted_scopes ?? []), ...grantedScopes])];

    // Store tokens in dedicated admin_google_tokens table
    await upsertGoogleTokens(supabase, state.userId, {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token ?? existing?.refresh_token ?? "",
      token_expires_at: expiresAt,
      granted_scopes: mergedScopes,
    });

    // If calendar scopes were requested, ensure interviewer record exists
    const hasCalendarScopes = grantedScopes.some((s) =>
      GOOGLE_CALENDAR_SCOPES.includes(s as (typeof GOOGLE_CALENDAR_SCOPES)[number]),
    );
    if (hasCalendarScopes) {
      const { error: interviewerError } = await supabase.from("interviewers").upsert(
        {
          user_id: state.userId,
          is_active: true,
        },
        { onConflict: "user_id" },
      );

      if (interviewerError) {
        logError(interviewerError, {
          action: "google-oauth-callback",
          extra: { detail: "Failed to upsert interviewer", userId: state.userId },
        });
      }
    }

    // Revalidate settings pages so they reflect the updated connection state
    invalidate.settingsIntegrations();

    return NextResponse.redirect(new URL(`${state.returnUrl}?success=connected`, appOrigin));
  } catch (err) {
    logError(err, {
      action: "google-oauth-callback",
      userId: state.userId,
      extra: {
        hasCode: !!code,
        origin: request.nextUrl.origin,
      },
    });

    const errorCode =
      err instanceof GoogleAuthError && err.code === "EXCHANGE_FAILED" ? "exchange_failed" : "server_error";
    return NextResponse.redirect(new URL(`${state.returnUrl}?error=${errorCode}`, appOrigin));
  }
}
