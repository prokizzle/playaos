import { type NextRequest, NextResponse } from "next/server";

import { exchangeCodeForTokens } from "@playa-os/portal-data/google/config";
import { GOOGLE_CALENDAR_SCOPES } from "@playa-os/portal-data/google/constants";
import { getOrgGoogleTokens, upsertOrgGoogleConnection } from "@playa-os/portal-data/google/tokens";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { addMinutes } from "date-fns";

import { verifyOrgGoogleState } from "@/lib/google-oauth-state";
import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

const GOOGLE_CALLBACK_PATH = "/api/orgs/google/callback";

export async function GET(request: NextRequest) {
  const searchParams = new URL(request.url).searchParams;
  const code = searchParams.get("code");
  const stateRaw = searchParams.get("state");
  const oauthError = searchParams.get("error");

  // Parse state up-front so we know where to redirect on failure.
  const state = stateRaw ? verifyOrgGoogleState(stateRaw) : null;
  const failureUrl = state ? `/orgs/${state.orgId}/integrations?error=auth_failed` : "/orgs?error=auth_failed";

  if (oauthError || !code || !stateRaw) {
    return NextResponse.redirect(new URL(failureUrl, request.url));
  }
  if (!state) {
    return NextResponse.redirect(new URL("/orgs?error=auth_failed", request.url));
  }

  // Re-verify the current platform user still has access to the org before the
  // privileged write. The HMAC-signed state proves the request originated from our
  // connect flow, but not that the live session is still authorized for the org.
  // This runs OUTSIDE the try below so requirePlatformUser()'s NEXT_REDIRECT (the
  // framework's login-redirect mechanism) propagates instead of being swallowed by
  // the catch and turned into a server_error redirect.
  const user = await requirePlatformUser();
  const org = await requireOrgAccess(state.orgId, user.id);
  if (!org) {
    return NextResponse.redirect(new URL(`/orgs/${state.orgId}/integrations?error=unauthorized`, request.url));
  }

  try {
    const origin = new URL(request.url).origin;
    const redirectUri = `${origin}${GOOGLE_CALLBACK_PATH}`;
    const tokens = await exchangeCodeForTokens(code, redirectUri);
    // Store the true Google-returned expiry. getValidOrgGoogleAccessToken already
    // refreshes within 5 min of expiry, so subtracting 5 here double-buffers and
    // forces refresh churn ~10 min early.
    const expiresAt = addMinutes(new Date(), Math.floor(tokens.expires_in / 60));

    const grantedScopes = tokens.scope ? tokens.scope.split(" ") : [...GOOGLE_CALENDAR_SCOPES];

    // Detect the unusable fresh-insert case: Google omitted a refresh_token AND the org
    // has none on file. The upsert's conflict-set preserves the live DB token atomically
    // (COALESCE/NULLIF on EXCLUDED.refresh_token), so we no longer pre-resolve `existing`
    // into the write value — doing so reintroduced a read-modify-write clobber race where
    // two concurrent connects could overwrite a fresh token with a stale one.
    const existing = await getOrgGoogleTokens(state.orgId);

    // Google returns a refresh_token on consent (access_type=offline + prompt=consent),
    // but defend against the brand-new connection where it omits one and we have no prior
    // token — persisting a blank refresh_token would store an unusable credential. On a
    // re-consent (conflict/update) the SQL COALESCE keeps the existing token.
    if (!tokens.refresh_token && !existing?.refresh_token) {
      logError(new Error("Google omitted refresh_token and no existing token to reuse"), {
        action: "platform-org-google-callback",
        extra: { orgId: state.orgId },
      });
      return NextResponse.redirect(new URL(`/orgs/${state.orgId}/integrations?error=auth_failed`, request.url));
    }

    await upsertOrgGoogleConnection(
      state.orgId,
      {
        access_token: tokens.access_token,
        // Pass "" (not the existing token) when Google omits one — the upsert's
        // conflict-set falls back to the live DB column atomically, avoiding the race.
        refresh_token: tokens.refresh_token ?? "",
        token_expires_at: expiresAt,
        granted_scopes: grantedScopes,
      },
      state.connectedByUserId,
    );

    return NextResponse.redirect(new URL(`/orgs/${state.orgId}/integrations?success=connected`, request.url));
  } catch (err) {
    logError(err, { action: "platform-org-google-callback", extra: { orgId: state.orgId } });
    return NextResponse.redirect(new URL(`/orgs/${state.orgId}/integrations?error=server_error`, request.url));
  }
}
