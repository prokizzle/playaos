import { type NextRequest, NextResponse } from "next/server";

import { signInRedirect } from "@/lib/auth-redirects";
import { readAuthConfig } from "@/lib/config";
import { authorizeUrl } from "@/lib/oauth";
import { codeChallenge, randomToken } from "@/lib/pkce";
import { safeReturnTo } from "@/lib/redirect-safe";
import {
  cookieOptions,
  sealTransaction,
  TRANSACTION_COOKIE,
  TRANSACTION_MAX_AGE,
  TRANSACTION_PATH,
} from "@/lib/session";

/** Starts PlayaOS sign-in: a PKCE transaction sealed in a short-lived cookie, then the authorize redirect. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = readAuthConfig();
  if (!auth.ok) return signInRedirect(request.url, "not-configured");
  try {
    const state = randomToken();
    const codeVerifier = randomToken();
    const transaction = await sealTransaction(auth.config.sessionSecret, {
      state,
      codeVerifier,
      returnTo: safeReturnTo(request.nextUrl.searchParams.get("return_to")),
      createdAt: Date.now(),
    });
    const response = NextResponse.redirect(
      authorizeUrl(auth.config, { state, codeChallenge: await codeChallenge(codeVerifier) }),
    );
    response.headers.set("Cache-Control", "no-store");
    response.cookies.set(TRANSACTION_COOKIE, transaction, {
      ...cookieOptions,
      path: TRANSACTION_PATH,
      maxAge: TRANSACTION_MAX_AGE,
    });
    return response;
  } catch (error) {
    console.error("[camp-site] sign-in start failed", error);
    return signInRedirect(request.url, "auth-failed");
  }
}
