import { logError, logWarning } from "@/lib/errors/logger";

import {
  type CookieEntry,
  type CookieWrite,
  type PlayaosSession,
  readSessionCookie,
  sessionCookieWrites,
} from "./session-cookie";
import { refresh, TokenEndpointError } from "./token-endpoint";

/** Refresh when the access token expires within this many seconds (ADR-102 step 7). */
export const REFRESH_WINDOW_SECONDS = 60;

export interface ProxySession {
  /** Session usable for this request, refreshed if it was due; null when signed out. */
  session: PlayaosSession | null;
  /** Cookies to write on both the forwarded request and the response. Empty unless a refresh succeeded. */
  writes: CookieWrite[];
}

/**
 * Read the sealed session for the request proxy, refreshing it when due.
 *
 * A failed refresh never writes the session cookie. Each request only sees its
 * own cookie snapshot, so a sibling request may already have rotated the
 * refresh token and set a fresh cookie this one cannot see; clearing or
 * overwriting here could destroy that newer session. Comparing the cookie to
 * the token we tried to refresh is no defence, because the stale snapshot
 * always matches. So the only compare-and-set available is "write nothing":
 * the browser keeps whatever cookie it holds now, and this request is treated
 * as signed out once its access token has actually expired. Only a successful
 * refresh or the sign-in callback writes the cookie (ADR-102, Refresh rotation).
 */
export async function resolveProxySession(cookies: CookieEntry[]): Promise<ProxySession> {
  const session = readSessionCookie(cookies);
  if (!session) return { session: null, writes: [] };

  const now = Math.floor(Date.now() / 1000);
  if (session.expiresAt - now > REFRESH_WINDOW_SECONDS) return { session, writes: [] };

  try {
    const refreshed = await refresh(session.refreshToken);
    return { session: refreshed, writes: sessionCookieWrites(refreshed, cookies) };
  } catch (error) {
    if (error instanceof TokenEndpointError && error.status >= 400 && error.status < 500) {
      logWarning("PlayaOS session refresh rejected", {
        action: "proxy.playaosRefresh",
        extra: { status: error.status, code: error.code },
      });
    } else {
      logError(error, { action: "proxy.playaosRefresh" });
    }
    // Still inside its lifetime: keep using it and let the next request retry the refresh.
    return { session: session.expiresAt > now ? session : null, writes: [] };
  }
}
