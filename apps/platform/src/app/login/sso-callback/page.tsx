import { redirect } from "next/navigation";

import { AUTH_APP_URL } from "@/lib/auth-app-url";

// All OAuth callbacks now flow through auth.playaos.app. Any stale URL
// hitting this path (e.g., an in-flight OAuth round-trip from before the
// migration) gets bounced to the auth app's own SSO callback page with
// the OAuth params (code, state, …) preserved, so the auth app can attempt
// to complete sign-in. Worst case: the auth app surfaces a visible callback
// error instead of silently dropping the user back at /login.
interface SSOCallbackPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function SSOCallbackPage({ searchParams }: SSOCallbackPageProps) {
  const sp = await searchParams;
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (Array.isArray(value)) {
      for (const v of value) qs.append(key, v);
    } else if (typeof value === "string") {
      qs.set(key, value);
    }
  }
  const query = qs.toString();
  redirect(`${AUTH_APP_URL}/login/sso-callback${query ? `?${query}` : ""}`);
}
