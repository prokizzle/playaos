import { NextResponse, type NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { oauthConfig } from "@/lib/playaos/oauth";
import { safeNext } from "@/lib/playaos/redirect-safe";
import {
  cookieOptions,
  sealTransaction,
  TRANSACTION_COOKIE,
  TRANSACTION_PATH,
  TRANSACTION_MAX_AGE,
} from "@/lib/playaos/session-codec";

export async function GET(req: NextRequest) {
  try {
    const config = oauthConfig();
    if (req.nextUrl.origin !== config.appOrigin) throw new Error("Unregistered OAuth request origin");
    const random = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
    const state = random();
    const codeVerifier = random();
    const challenge = Buffer.from(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier)),
    ).toString("base64url");
    const transaction = await sealTransaction({
      state,
      codeVerifier,
      next: safeNext(req.nextUrl.searchParams.get("return_to")),
      createdAt: Date.now(),
    });
    const authorize = new URL(`${config.authBase}/oauth/authorize`);
    authorize.search = new URLSearchParams({
      response_type: "code",
      client_id: config.clientId ?? "",
      redirect_uri: config.redirectUri,
      scope: "openid profile email",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
    }).toString();
    const response = NextResponse.redirect(authorize);
    response.headers.set("Cache-Control", "no-store");
    response.cookies.set(TRANSACTION_COOKIE, transaction, {
      ...cookieOptions,
      path: TRANSACTION_PATH,
      maxAge: TRANSACTION_MAX_AGE,
    });
    return response;
  } catch (error) {
    Sentry.captureException(error, { tags: { kind: "playaos", op: "oauth-start" } });
    return NextResponse.redirect(new URL("/sign-in?error=auth-failed", req.url));
  }
}
