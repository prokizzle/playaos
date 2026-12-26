import { type NextRequest, NextResponse } from "next/server";

import { signInRedirect } from "@/lib/auth-redirects";
import { readAuthConfig } from "@/lib/config";
import { exchangeCode } from "@/lib/oauth";
import { cookieOptions, readTransaction, sessionWrites, TRANSACTION_COOKIE, TRANSACTION_PATH } from "@/lib/session";

/** Finishes PlayaOS sign-in: checks `state`, swaps the code for tokens and stores the sealed session. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = readAuthConfig();
  if (!auth.ok) return signInRedirect(request.url, "not-configured");
  const params = request.nextUrl.searchParams;
  if (params.get("error")) return clearTransaction(signInRedirect(request.url, "denied"));

  const transaction = await readTransaction(auth.config.sessionSecret, request.cookies.get(TRANSACTION_COOKIE)?.value);
  const code = params.get("code");
  if (!transaction || !code || params.get("state") !== transaction.state) {
    return clearTransaction(signInRedirect(request.url, "auth-failed"));
  }
  try {
    const tokens = await exchangeCode(auth.config, code, transaction.codeVerifier);
    const response = NextResponse.redirect(new URL(transaction.returnTo, request.url), 303);
    response.headers.set("Cache-Control", "no-store");
    for (const cookie of await sessionWrites(auth.config.sessionSecret, tokens, request.cookies.getAll())) {
      response.cookies.set(cookie.name, cookie.value, { ...cookieOptions, maxAge: cookie.maxAge });
    }
    return clearTransaction(response);
  } catch (error) {
    console.error("[camp-site] code exchange failed", error);
    return clearTransaction(signInRedirect(request.url, "auth-failed"));
  }
}

function clearTransaction(response: NextResponse): NextResponse {
  response.cookies.set(TRANSACTION_COOKIE, "", { ...cookieOptions, path: TRANSACTION_PATH, maxAge: 0 });
  return response;
}
