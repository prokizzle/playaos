import { type NextRequest, NextResponse } from "next/server";

import { exchangeCodeForTokens, verifyState } from "@playa-os/portal-data/google/config";
import { GOOGLE_AUTH_CALLBACK_PATH, GOOGLE_CALENDAR_SCOPES } from "@playa-os/portal-data/google/constants";
import { GoogleAuthError } from "@playa-os/portal-data/google/errors";
import { getGoogleTokens, upsertGoogleTokens } from "@playa-os/portal-data/google/tokens";
import { invalidate } from "@playa-os/portal-infra/cache/invalidate";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { addMinutes } from "date-fns";
import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { interviewers, profiles } from "@/lib/drizzle/schema/schema";
import { checkRateLimit } from "@/lib/google/rate-limit";

const DEFAULT_RETURN_URL = "/admin/settings/scheduling";

export async function GET(request: NextRequest) {
  // Rate limit by IP
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown";
  if (!checkRateLimit(ip)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get("code");
  const stateRaw = searchParams.get("state");
  const error = searchParams.get("error");

  // Handle OAuth errors from Google (e.g. user denied consent)
  if (error) {
    return NextResponse.redirect(new URL(`${DEFAULT_RETURN_URL}?error=auth_failed`, request.url));
  }

  if (!code || !stateRaw) {
    return NextResponse.redirect(new URL(`${DEFAULT_RETURN_URL}?error=missing_params`, request.url));
  }

  // Verify HMAC-signed state -- reject forged/tampered state
  const state = verifyState(stateRaw);
  if (!state) {
    return NextResponse.redirect(new URL(`${DEFAULT_RETURN_URL}?error=auth_failed`, request.url));
  }

  try {
    // Check user exists and is admin
    const profile = await db.query.profiles.findFirst({
      columns: { id: true, role: true, orgId: true },
      where: eq(profiles.id, state.userId),
    });

    if (!profile?.role || !["admin", "super_admin"].includes(profile.role)) {
      return NextResponse.redirect(new URL(`${state.returnUrl}?error=unauthorized`, request.url));
    }

    // profiles.org_id FK is set-null on delete — the profile must still have
    // an org to receive Google tokens (V9: upsertGoogleTokens no longer falls
    // back to getDefaultOrgId; caller passes the user's actual orgId).
    if (!profile.orgId) {
      return NextResponse.redirect(new URL(`${state.returnUrl}?error=unauthorized`, request.url));
    }

    // Exchange code for tokens (use request origin to match what button sent)
    const redirectUri = `${request.nextUrl.origin}${GOOGLE_AUTH_CALLBACK_PATH}`;
    const tokens = await exchangeCodeForTokens(code, redirectUri);
    const expiresAt = addMinutes(new Date(), Math.floor(tokens.expires_in / 60) - 5);

    // Google returns actually granted scopes in the response (space-separated)
    const grantedScopes = tokens.scope ? tokens.scope.split(" ") : state.requestedScopes;

    // Merge with any previously stored scopes
    const existing = await getGoogleTokens(state.userId);
    const mergedScopes = [...new Set([...(existing?.granted_scopes ?? []), ...grantedScopes])];

    // Store tokens in dedicated admin_google_tokens table.
    // orgId comes from the already-fetched profile — no getDefaultOrgId
    // fallback (V9).
    await upsertGoogleTokens(
      state.userId,
      {
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token ?? existing?.refresh_token ?? "",
        token_expires_at: expiresAt,
        granted_scopes: mergedScopes,
      },
      profile.orgId,
    );

    // If calendar scopes were requested, ensure interviewer record exists
    const hasCalendarScopes = grantedScopes.some((s) =>
      GOOGLE_CALENDAR_SCOPES.includes(s as (typeof GOOGLE_CALENDAR_SCOPES)[number]),
    );
    if (hasCalendarScopes) {
      try {
        await db
          .insert(interviewers)
          .values({
            userId: state.userId,
            isActive: true,
            orgId: profile.orgId,
          })
          .onConflictDoUpdate({
            target: interviewers.userId,
            set: { isActive: true },
          });
      } catch (interviewerError) {
        logError(interviewerError, {
          action: "google-oauth-callback",
          extra: { detail: "Failed to upsert interviewer", userId: state.userId },
        });
      }
    }

    // Revalidate settings pages so they reflect the updated connection state
    invalidate.settingsIntegrations();

    return NextResponse.redirect(new URL(`${state.returnUrl}?success=connected`, request.url));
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
    return NextResponse.redirect(new URL(`${state.returnUrl}?error=${errorCode}`, request.url));
  }
}
