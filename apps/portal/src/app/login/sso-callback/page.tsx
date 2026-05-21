import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { buildAuthRedirectUrl } from "@/lib/login-redirect";

/**
 * Portal /login/sso-callback — thin server-side redirect to auth.playaos.app.
 *
 * The auth-app owns the OAuth handoff. If an in-flight OAuth round-trip lands
 * here (e.g. a misconfigured provider, or a user with a stale bookmark), the
 * callback's query params — `code`, `state`, Clerk handshake tokens — must
 * propagate verbatim or the auth handler at auth.playaos.app can't complete
 * the flow.
 */
export default async function SSOCallbackPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const h = await headers();
  const params = await searchParams;
  const host = h.get("host") ?? "";
  const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") {
      qs.set(key, value);
    } else if (Array.isArray(value)) {
      for (const item of value) qs.append(key, item);
    }
  }

  redirect(buildAuthRedirectUrl(host, baseDomain, "/login/sso-callback", qs));
}
