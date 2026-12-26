import { NextResponse } from "next/server";

export type SignInError = "not-configured" | "auth-failed" | "denied";

/** Back to the sign-in page with a reason the page explains. */
export function signInRedirect(requestUrl: string, error: SignInError): NextResponse {
  const url = new URL("/sign-in", requestUrl);
  url.searchParams.set("error", error);
  const response = NextResponse.redirect(url, 303);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
