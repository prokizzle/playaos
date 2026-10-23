import { NextResponse, type NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { exchangeCode, oauthConfig, type SessionPayload } from "@/lib/playaos/oauth";
import { resolveMemberClaims, isBrcMember, isBrcAdmin, isIdentityUnavailable } from "@/lib/playaos/verify";
import { safeNext } from "@/lib/playaos/redirect-safe";
import {
  cookieOptions,
  readTransaction,
  sessionCookieWrites,
  TRANSACTION_COOKIE,
  TRANSACTION_PATH,
} from "@/lib/playaos/session-codec";

export async function GET(req: NextRequest) {
  let response: NextResponse;
  let exchangedSession: SessionPayload | null = null;
  try {
    const config = oauthConfig();
    if (req.nextUrl.origin !== config.appOrigin) throw new Error("Unregistered OAuth callback origin");
    const tx = await readTransaction(req.cookies.get(TRANSACTION_COOKIE)?.value);
    const code = req.nextUrl.searchParams.get("code");
    const state = req.nextUrl.searchParams.get("state");
    if (!tx || !code || !state || tx.state !== state || req.nextUrl.searchParams.has("error")) {
      throw new Error("Invalid OAuth transaction");
    }
    const session = await exchangeCode(code, tx.codeVerifier);
    exchangedSession = session;
    const claims = await resolveMemberClaims(session.accessToken);
    if (!isBrcMember(claims)) response = NextResponse.redirect(new URL("/admin-403", config.appOrigin));
    else {
      let next = safeNext(tx.next);
      if (!isBrcAdmin(claims) && (next === "/admin" || next.startsWith("/admin/") || next.startsWith("/admin?")))
        next = "/member";
      response = NextResponse.redirect(new URL(next, config.appOrigin));
      for (const c of await sessionCookieWrites(session, req.cookies.getAll()))
        response.cookies.set(c.name, c.value, { ...cookieOptions, maxAge: c.maxAge });
    }
  } catch (error) {
    Sentry.captureException(error, { tags: { kind: "playaos", op: "oauth-callback" } });
    if (isIdentityUnavailable(error) && exchangedSession) {
      response = new NextResponse(
        '<!doctype html><html lang="en"><meta charset="utf-8"><title>Camp temporarily unavailable</title><main><h1>Camp temporarily unavailable</h1><p>Your sign-in is saved. Please retry opening your camp portal.</p><a href="/member">Retry camp portal</a></main></html>', {
        status: 503,
        headers: { "Retry-After": String(error.retryAfter), "Content-Type": "text/html; charset=utf-8" },
      });
      for (const c of await sessionCookieWrites(exchangedSession, req.cookies.getAll()))
        response.cookies.set(c.name, c.value, { ...cookieOptions, maxAge: c.maxAge });
    } else response = NextResponse.redirect(new URL("/sign-in?error=auth-failed", req.url));
  }
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.cookies.set(TRANSACTION_COOKIE, "", { ...cookieOptions, path: TRANSACTION_PATH, maxAge: 0 });
  return response;
}
