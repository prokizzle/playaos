import { cookies } from "next/headers";

import type { SupabaseClient } from "@supabase/supabase-js";

import { identifyFromDb } from "@/lib/analytics";
import {
  AUTH_REDIRECT_COOKIE_NAME,
  getRedirectPathForProfile,
  isAllowedExternalRedirectUrl,
} from "@/lib/contracts/login-redirect";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import type { Database } from "@/types/database";

/**
 * Shared post-auth redirect resolution.
 *
 * After successful authentication (password sign-in or password reset):
 * 1. Check for external redirect cookie (cross-app auth) — if found, return immediately
 * 2. Look up profile for role-based redirect
 * 3. Fire analytics identify (non-blocking — failures won't break auth)
 * 4. Return the redirect path
 */
export async function resolvePostAuthRedirect(supabase: SupabaseClient<Database>, userId: string): Promise<string> {
  // 1. Check for external redirect cookie
  const cookieStore = await cookies();
  const redirectCookie = cookieStore.get(AUTH_REDIRECT_COOKIE_NAME)?.value;

  if (redirectCookie) {
    try {
      const url = decodeURIComponent(redirectCookie);
      if (isAllowedExternalRedirectUrl(url)) {
        cookieStore.delete(AUTH_REDIRECT_COOKIE_NAME);
        logInfo("External redirect resolved", { action: "postAuth", extra: { url } });
        return url;
      }
    } catch (err) {
      logWarning("Failed to resolve external redirect cookie", {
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

  // 4. Return redirect path
  const path = getRedirectPathForProfile(profile ?? { role: null, status: null });
  logInfo("Post-auth redirect resolved", { action: "postAuth", extra: { userId, path } });
  return path;
}
