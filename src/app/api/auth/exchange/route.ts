import { NextResponse } from "next/server";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { exchangeCode } from "@playaos/api-client";
import { z } from "zod";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  code: z.string().min(1),
  code_verifier: z.string().min(1),
  client_id: z.string().min(1),
  redirect_uri: z
    .string()
    .min(1)
    .refine((v) => {
      try {
        new URL(v);
        return true;
      } catch {
        return false;
      }
    }, "redirect_uri must be a valid URL"),
});

const noStoreHeaders = { "Cache-Control": "no-store" };

/**
 * POST /api/auth/exchange — server-side OAuth code exchange proxy.
 *
 * Accepts the PKCE code + verifier from the browser, exchanges them server-side
 * with the confidential client secret (PLAYAOS_CLIENT_SECRET env var), and
 * returns the resulting idToken. The refreshToken is stored in an HTTP-only
 * cookie so the client can refresh the session later.
 */
export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "invalid_body" }, { status: 400 });
  }

  const clientSecret = process.env.PLAYAOS_CLIENT_SECRET;
  if (!clientSecret) {
    return NextResponse.json({ error: "server_misconfigured" }, { status: 500 });
  }

  const clientId = parsed.data.client_id;
  const expectedClientId = process.env.NEXT_PUBLIC_PLAYAOS_CLIENT_ID;
  if (expectedClientId && clientId !== expectedClientId) {
    return NextResponse.json({ error: "client_id_mismatch" }, { status: 400 });
  }

  try {
    const result = await exchangeCode({
      code: parsed.data.code,
      codeVerifier: parsed.data.code_verifier,
      clientId,
      redirectUri: parsed.data.redirect_uri,
      clientSecret,
    });

    const response = NextResponse.json(
      { idToken: result.idToken, expiresAt: result.expiresAt },
      { headers: noStoreHeaders },
    );

    if (result.refreshToken) {
      response.cookies.set("playaos_refresh_token", result.refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 30 * 24 * 60 * 60, // 30 days
      });
    }

    return response;
  } catch (err) {
    logError(err, { action: "auth.exchange" });
    return NextResponse.json({ error: "exchange_failed" }, { status: 502, headers: noStoreHeaders });
  }
}
