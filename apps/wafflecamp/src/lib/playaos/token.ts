import { cookies } from "next/headers";

import { createClient } from "@/lib/supabase/server";

import { globalBackend } from "./flag";
import { readSessionCookie } from "./oauth/session-cookie";

/**
 * The acting member's session JWT, used to bind `getPlayaos()` to the person
 * making the request (ADR-086). Server-only; returns null when there is no
 * session.
 *
 * Under `PLAYAOS_BACKEND=playaos` it is the PlayaOS access token from the
 * sealed session cookie (ADR-102). It is never refreshed here, because server
 * components cannot set cookies; the proxy refreshes it before the request
 * gets this far, and an expired token reads as no session.
 *
 * Under `legacy` it validates with `getUser()` first — like the rest of the
 * repo's RSC auth gate — because `getSession()` alone can serve a stale or
 * missing session in a Server Component. The token is then read from the
 * refreshed session.
 */
export async function getMemberToken(): Promise<string | null> {
  if (globalBackend() === "playaos") {
    const session = readSessionCookie((await cookies()).getAll());
    if (!session || session.expiresAt <= Math.floor(Date.now() / 1000)) return null;
    return session.accessToken;
  }

  const supabase = await createClient();

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return null;

  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.access_token ?? null;
}
