import { type NextRequest, NextResponse } from "next/server";

import { logError } from "@playa-os/portal-infra/errors/logger";

export const dynamic = "force-dynamic";

const noStoreHeaders = { "Cache-Control": "no-store" };

function authBaseUrl(): string {
  return process.env.NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL ?? "https://auth.playaos.app";
}

/**
 * GET /api/auth/refresh — refreshes the ID token using the stored refresh token.
 *
 * Reads `playaos_refresh_token` from the HTTP-only cookie, exchanges it for a
 * new idToken at the auth server, and returns the fresh token. Rotates the
 * refresh cookie with the new value.
 */
export async function GET(request: NextRequest) {
  const refreshToken = request.cookies.get("playaos_refresh_token")?.value;
  if (!refreshToken) {
    return NextResponse.json({ error: "no_refresh_token" }, { status: 401 });
  }

  const clientSecret = process.env.PLAYAOS_CLIENT_SECRET;
  if (!clientSecret) {
    return NextResponse.json({ error: "server_misconfigured" }, { status: 500 });
  }

  const clientId = process.env.NEXT_PUBLIC_PLAYAOS_CLIENT_ID;
  if (!clientId) {
    return NextResponse.json({ error: "server_misconfigured" }, { status: 500 });
  }

  try {
    const res = await fetch(`${authBaseUrl()}/api/auth/v1/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        refresh_token: refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
      }),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const error = typeof body?.error === "string" ? body.error : "refresh_failed";

      const status = res.status === 401 ? 401 : 502;
      const response = NextResponse.json({ error }, { status, headers: noStoreHeaders });

      // Only invalidate the cookie when the refresh token itself is rejected
      // (expired, revoked, re-used), not on transient server errors.
      if (res.status === 401 || res.status === 400) {
        response.cookies.delete("playaos_refresh_token");
      }
      return response;
    }

    const body = await res.json();
    if (!body.idToken || !body.expiresAt) {
      return NextResponse.json({ error: "malformed_refresh_response" }, { status: 502, headers: noStoreHeaders });
    }

    const response = NextResponse.json(
      { idToken: body.idToken, expiresAt: body.expiresAt },
      { headers: noStoreHeaders },
    );

    if (body.refreshToken) {
      response.cookies.set("playaos_refresh_token", body.refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 30 * 24 * 60 * 60,
      });
    }

    return response;
  } catch (err) {
    logError(err, { action: "auth.refresh" });
    return NextResponse.json({ error: "refresh_failed" }, { status: 502, headers: noStoreHeaders });
  }
}
