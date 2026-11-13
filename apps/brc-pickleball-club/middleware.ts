import { NextResponse, type NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { resolveMemberClaims, isBrcAdmin, isBrcMember, isIdentityUnavailable } from "@/lib/playaos/verify";
import { refreshSession, isSessionExpired } from "@/lib/playaos/session";
import { cookieOptions, readSessionCookie, sessionCookieWrites } from "@/lib/playaos/session-codec";
import { safeNext } from "@/lib/playaos/redirect-safe";
import {
  EVENT_SELECTION_COOKIE,
  EVENT_SELECTION_HEADER,
  encodeEventSelection,
  selectEvent,
} from "@/lib/playaos/event-selection";

export const config = { matcher: ["/((?!api|_next/|favicon.ico|robots.txt|sitemap.xml|.*\\..*).*)"] };

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (req.nextUrl.hostname === "www.brcpickleballclub.com") {
    const url = new URL(req.url);
    url.hostname = "brcpickleballclub.com";
    return NextResponse.redirect(url, 308);
  }
  if (pathname.startsWith("/ingest")) return NextResponse.next();
  if (pathname !== "/" && pathname.endsWith("/")) {
    const url = new URL(req.url);
    url.pathname = pathname.slice(0, -1);
    return NextResponse.redirect(url, 308);
  }
  const admin = pathname === "/admin" || pathname.startsWith("/admin/");
  const member = pathname === "/member" || pathname.startsWith("/member/");
  if (!admin && !member) return NextResponse.next();

  let rotatedSession: Awaited<ReturnType<typeof refreshSession>> = null;
  try {
    let session = await readSessionCookie(req.cookies.getAll());
    if (!session) return redirectToSignIn(req);
    let refreshed = false;
    if (isSessionExpired(session, session.refreshToken ? 60000 : 0)) {
      if (!session.refreshToken) return redirectToSignIn(req);
      session = await refreshSession(session.refreshToken);
      if (!session) return redirectToSignIn(req);
      refreshed = true;
      rotatedSession = session;
    }
    let claims: Awaited<ReturnType<typeof resolveMemberClaims>>;
    try {
      claims = await resolveMemberClaims(session.accessToken);
    } catch (error) {
      const status = typeof error === "object" && error !== null && "status" in error ? error.status : undefined;
      // The issuer may expire a token slightly before our local expiry. Retry once;
      // other refusals and a rejected replacement must remain denied.
      if (status !== 401 || refreshed || !session.refreshToken) throw error;
      session = await refreshSession(session.refreshToken);
      if (!session) return redirectToSignIn(req);
      refreshed = true;
      rotatedSession = session;
      claims = await resolveMemberClaims(session.accessToken);
    }
    if (!(admin ? isBrcAdmin(claims) : isBrcMember(claims))) {
      const response = NextResponse.redirect(new URL("/admin-403", req.url));
      if (rotatedSession) {
        for (const c of await sessionCookieWrites(rotatedSession, req.cookies.getAll()))
          response.cookies.set(c.name, c.value, { ...cookieOptions, maxAge: c.maxAge });
      }
      return response;
    }
    if (!refreshed) return nextWithEventSelection(req, member, new Headers(req.headers));
    const writes = await sessionCookieWrites(session, req.cookies.getAll());
    const forwarded = new Map(req.cookies.getAll().map((c) => [c.name, c.value]));
    for (const c of writes) {
      if (c.maxAge === 0) forwarded.delete(c.name);
      else forwarded.set(c.name, c.value);
    }
    const headers = new Headers(req.headers);
    headers.set("cookie", [...forwarded].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("; "));
    const response = nextWithEventSelection(req, member, headers);
    for (const c of writes) response.cookies.set(c.name, c.value, { ...cookieOptions, maxAge: c.maxAge });
    return response;
  } catch (error) {
    Sentry.captureException(error, { tags: { kind: "playaos", op: "middleware-identity" } });
    if (isIdentityUnavailable(error)) {
      const response = new NextResponse("Camp identity is temporarily unavailable. Please retry.", {
        status: 503,
        headers: { "Cache-Control": "no-store", "Retry-After": String(error.retryAfter) },
      });
      if (rotatedSession) {
        for (const c of await sessionCookieWrites(rotatedSession, req.cookies.getAll()))
          response.cookies.set(c.name, c.value, { ...cookieOptions, maxAge: c.maxAge });
      }
      return response;
    }
    return redirectToSignIn(req);
  }
}
/**
 * Continue an authorised request. Only this middleware decides the member shell's event
 * (playa-0i3qp.11.109): a client-sent selection header is dropped, and a `/member` request carries
 * the link's `?eventId=`, else the remembered cookie. It never writes that cookie: it cannot know
 * whether the API accepts the pair, so a member page remembers a link selection only after its read
 * succeeds (`rememberEventSelection`, #2509 review).
 */
function nextWithEventSelection(req: NextRequest, member: boolean, headers: Headers): NextResponse {
  headers.delete(EVENT_SELECTION_HEADER);
  if (!member) return NextResponse.next({ request: { headers } });
  const selection = selectEvent(req.nextUrl.searchParams, req.cookies.get(EVENT_SELECTION_COOKIE)?.value);
  const value = encodeEventSelection(selection);
  if (value !== null) headers.set(EVENT_SELECTION_HEADER, value);
  return NextResponse.next({ request: { headers } });
}
function redirectToSignIn(req: NextRequest) {
  const url = new URL("/sign-in", req.url);
  url.searchParams.set("return_to", safeNext(req.nextUrl.pathname + req.nextUrl.search));
  return NextResponse.redirect(url);
}
