import { redirect } from "next/navigation";

import { AUTH_APP_URL } from "@/lib/auth-app-url";

// The platform host (app.playaos.app) consolidates auth into apps/auth
// (auth.playaos.app). This page is a thin server-side redirect (Next.js
// `redirect()` issues a 307) to keep parity with the portal app's /login
// redirect (PLA-577). The earlier scaffold here was a half-built
// legacy auth-provider prototype that shipped a non-functional form — see PR
// description for the diagnosis.
//
// Preserves `return_to` from the caller so deep links survive the bounce
// to the auth app (e.g., /orgs/new → /login?return_to=/orgs/new → auth →
// back to /orgs/new on the platform host).
interface LoginPageProps {
  // Next.js delivers duplicate query keys as string[]; type accordingly
  // so a stray `?return_to=a&return_to=b` doesn't coerce to "a,b" via
  // encodeURIComponent and send users to a bogus path.
  searchParams: Promise<{ return_to?: string | string[] }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { return_to } = await searchParams;
  const returnTo = (Array.isArray(return_to) ? return_to[0] : return_to) ?? "/";
  redirect(`${AUTH_APP_URL}/login?return_to=${encodeURIComponent(returnTo)}`);
}
