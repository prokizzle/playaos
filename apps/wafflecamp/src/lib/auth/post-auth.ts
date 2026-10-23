import { cookies } from "next/headers";

import type { SupabaseClient } from "@supabase/supabase-js";

import { identifyFromDb } from "@/lib/analytics";
import { resolveAuthDestination } from "@/lib/auth/resolve-destination";
import {
  AUTH_REDIRECT_COOKIE_NAME,
  isAllowedExternalRedirectUrl,
  isAllowedInternalRelativePath,
} from "@/lib/contracts/login-redirect";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { globalBackend } from "@/lib/playaos/flag";
import type { Database } from "@/types/database";

const PLAYAOS_START = "/auth/playaos/start";

/**
 * Shared post-auth redirect resolution.
 *
 * After successful authentication (password sign-in or password reset):
 * 1. Check for external redirect cookie (cross-app auth) — if found, return immediately
 * 2. Look up profile for role-based redirect
 * 3. Fire analytics identify (non-blocking — failures won't break auth)
 * 4. Return the redirect path
 *
 * Under `PLAYAOS_BACKEND=playaos` the callers (password sign-in, verify, reset)
 * have only established a legacy Supabase session, which PlayaOS rejects. They
 * are sent through PlayaOS sign-in instead (ADR-102); its callback honours the
 * `auth_redirect` cookie and routes by the PlayaOS member.
 */
export async function resolvePostAuthRedirect(supabase: SupabaseClient<Database>, userId: string): Promise<string> {
  if (globalBackend() === "playaos") {
    logInfo("Post-auth redirect resolved", {
      action: "postAuth",
      extra: { userId, path: PLAYAOS_START, backend: "playaos" },
    });
    return PLAYAOS_START;
  }

  // 1. Check for external redirect cookie
  const cookieStore = await cookies();
  const redirectCookie = cookieStore.get(AUTH_REDIRECT_COOKIE_NAME)?.value;

  if (redirectCookie) {
    try {
      const url = decodeURIComponent(redirectCookie);
      if (isAllowedExternalRedirectUrl(url) || isAllowedInternalRelativePath(url)) {
        cookieStore.delete(AUTH_REDIRECT_COOKIE_NAME);
        logInfo("Redirect resolved from cookie", { action: "postAuth", extra: { url } });
        return url;
      }
    } catch (err) {
      logWarning("Failed to resolve redirect cookie", {
        action: "postAuth",
        extra: { error: err instanceof Error ? err.message : String(err) },
      });
    }
  }

  // 2. Look up profile for role-based redirect
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, status")
    .eq("id", userId)
    .single();

  if (profileError) {
    logError(profileError, { action: "postAuth.profileLookup", extra: { userId } });
  }

  // 3. Fire analytics identify (must not break auth flow)
  if (profile) {
    try {
      identifyFromDb(userId);
    } catch (err) {
      logError(err, { action: "postAuth.identify", extra: { userId } });
    }
  }

  // 4. Resolve redirect path (diverts unregistered accounts to the not-registered page)
  const path = await resolveAuthDestination(supabase, { userId, profile });
  logInfo("Post-auth redirect resolved", { action: "postAuth", extra: { userId, path } });
  return path;
}
