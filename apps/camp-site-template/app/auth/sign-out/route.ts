import { type NextRequest, NextResponse } from "next/server";

import { readAuthConfig } from "@/lib/config";
import { revokeSession } from "@/lib/oauth";
import { clearSessionWrites, cookieOptions, readSession } from "@/lib/session";

/** Signs out: ends the PlayaOS session (best effort) and always clears the local cookie. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const auth = readAuthConfig();
  const existing = request.cookies.getAll();
  if (auth.ok) {
    const session = await readSession(auth.config.sessionSecret, existing);
    if (session) await revokeSession(auth.config, session.accessToken);
  }
  const response = NextResponse.redirect(new URL("/", request.url), 303);
  for (const cookie of clearSessionWrites(existing)) {
    response.cookies.set(cookie.name, cookie.value, { ...cookieOptions, maxAge: 0 });
  }
  return response;
}
