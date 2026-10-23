import { type NextRequest, NextResponse } from "next/server";

import { logError, logWarning } from "@/lib/errors/logger";
import { globalBackend } from "@/lib/playaos/flag";
import {
  clearSessionCookieWrites,
  readSessionCookie,
  SESSION_COOKIE_OPTIONS,
} from "@/lib/playaos/oauth/session-cookie";
import { revokeSession } from "@/lib/playaos/oauth/token-endpoint";

/**
 * Sign out of PlayaOS (ADR-102 step 9). Ends this session and its refresh
 * token at PlayaOS, best effort, then clears the waffles cookie and goes home.
 * The OAuth grant and the separate `auth.playaos.app` session are kept, so the
 * next sign-in skips the consent screen and likely the password prompt.
 */
export async function POST(request: NextRequest) {
  if (globalBackend() !== "playaos") {
    return new NextResponse(null, { status: 404 });
  }

  const cookies = request.cookies.getAll();
  let session: ReturnType<typeof readSessionCookie> = null;
  try {
    session = readSessionCookie(cookies);
  } catch (error) {
    // Missing session secret: still clear the cookie below.
    logError(error, { action: "playaosAuth.logout" });
  }
  if (session && !(await revokeSession(session.accessToken))) {
    logWarning("PlayaOS logout call failed; clearing the local session anyway", { action: "playaosAuth.logout" });
  }

  // 303 so the browser follows with a GET.
  const response = NextResponse.redirect(new URL("/", request.nextUrl.origin), 303);
  for (const { name, value, maxAge } of clearSessionCookieWrites(cookies)) {
    response.cookies.set(name, value, { ...SESSION_COOKIE_OPTIONS, maxAge });
  }
  return response;
}
