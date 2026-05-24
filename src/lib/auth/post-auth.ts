import { cookies } from "next/headers";

import {
  AUTH_REDIRECT_COOKIE_NAME,
  getRedirectPathForProfile,
  isAllowedExternalRedirectUrl,
} from "@playa-os/portal-data/contracts/login-redirect";
import { logInfo, logWarning } from "@playa-os/portal-infra/errors/logger";

/**
 * Resolve post-auth redirect path.
 * Checks for external redirect cookie, falls back to role-based redirect.
 */
export async function resolvePostAuthRedirect(profile: {
  role: string | null;
  status: string | null;
}): Promise<string> {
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

  return getRedirectPathForProfile(profile);
}
