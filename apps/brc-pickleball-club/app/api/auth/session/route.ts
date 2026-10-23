// app/api/auth/session/route.ts
// POST: Receives { code, codeVerifier, redirectUri } from /auth/callback,
//   runs the PKCE exchange against the PlayaOS IdP, verifies the resulting
//   idToken's claims (BRC org + member role), sets the HttpOnly session cookie.
//   Gate is member-level (broadest allowed): /admin vs /member access is
//   enforced per-route by middleware + layouts, not at session creation.
// DELETE: Clears the cookie (sign-out).

import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { exchangeCode, type ExchangeResult } from "@playaos/api-client";
import { verifyIdToken, isBrcMember } from "@/lib/playaos/verify";
import { setSessionCookie, clearSessionCookie } from "@/lib/playaos/session";
import { getActiveClientCredentials } from "@/lib/playaos/oauth-client.server";

const AUTH_BASE =
  process.env.NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL ?? "https://auth.playaos.app";

type ExchangeBody = {
  code?: string;
  codeVerifier?: string;
  redirectUri?: string;
};

export async function POST(req: Request) {
  const { clientId, clientSecret } = getActiveClientCredentials();
  if (!clientId) {
    return NextResponse.json(
      { ok: false, reason: "client-not-configured" },
      { status: 500 },
    );
  }

  let body: ExchangeBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, reason: "bad-json" }, { status: 400 });
  }
  const { code, codeVerifier, redirectUri } = body;
  if (!code || !codeVerifier || !redirectUri) {
    return NextResponse.json(
      { ok: false, reason: "missing-fields" },
      { status: 400 },
    );
  }

  // Run the PKCE exchange server-side via the SDK. When PLAYAOS_CLIENT_SECRET
  // is set the exchange runs as a confidential client and the IdP returns a
  // refreshToken — the middleware then refreshes inline so admins stay logged
  // in across token-expiry windows (no /sign-in bounce). Without the secret,
  // the client is public and sessions expire with the idToken.
  // Wrap in Promise.race for a 10s timeout: the SDK doesn't expose AbortSignal,
  // so the orphaned fetch may continue in the background, but the request
  // returns our clean `exchange-failed` response fast instead of hanging until
  // Vercel's function timeout fires.
  let tokens: ExchangeResult;
  try {
    tokens = await Promise.race<ExchangeResult>([
      exchangeCode({
        authBaseUrl: AUTH_BASE,
        clientId,
        clientSecret,
        code,
        codeVerifier,
        redirectUri,
      }),
      new Promise<ExchangeResult>((_, reject) =>
        setTimeout(() => reject(new Error("Exchange timed out after 10s")), 10_000),
      ),
    ]);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // OAuth `invalid_grant` = code already used / expired / verifier mismatch.
    // Recoverable by re-running the sign-in flow; treat as a breadcrumb rather
    // than a Sentry event so it doesn't alarm on routine user behavior
    // (back button, refresh of a stale /auth/callback URL).
    const isInvalidGrant = msg.includes("invalid_grant");
    if (isInvalidGrant) {
      Sentry.addBreadcrumb({
        category: "playaos",
        level: "warning",
        message: "PKCE exchange: invalid_grant (code reuse or expired)",
        data: { op: "exchange-code" },
      });
    } else {
      Sentry.captureException(err, {
        tags: { kind: "playaos", op: "exchange-code" },
      });
    }
    return NextResponse.json(
      {
        ok: false,
        reason: isInvalidGrant ? "code-used-or-expired" : "exchange-failed",
      },
      { status: 401 },
    );
  }

  // Verify the issued idToken before trusting it for the BRC admin gate.
  try {
    const claims = await verifyIdToken(tokens.idToken);
    if (!isBrcMember(claims)) {
      return NextResponse.json(
        { ok: false, reason: "not-brc-member" },
        { status: 403 },
      );
    }
    await setSessionCookie({
      idToken: tokens.idToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresAt,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "session-verify" },
    });
    return NextResponse.json(
      { ok: false, reason: "verify-failed" },
      { status: 401 },
    );
  }
}

export async function DELETE(req: Request) {
  // CSRF protection for logout: ensure the request is same-origin.
  // Fail closed — if neither Origin nor Referer is present we cannot
  // validate origin and must reject the request.
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const host = req.headers.get("host");

  if (!host) {
    return NextResponse.json(
      { ok: false, reason: "missing-host" },
      { status: 400 },
    );
  }

  let originOk = false;
  if (origin) {
    try {
      originOk = new URL(origin).host === host;
    } catch {
      return NextResponse.json({ ok: false, reason: "malformed-origin" }, { status: 400 });
    }
  }

  let refererOk = false;
  if (!originOk && referer) {
    try {
      refererOk = new URL(referer).host === host;
    } catch {
      // referer is optional and can be malformed by proxies
    }
  }

  if (!originOk && !refererOk) {
    return NextResponse.json(
      { ok: false, reason: "csrf-detected" },
      { status: 403 },
    );
  }

  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
