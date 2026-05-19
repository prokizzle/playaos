import { redirect } from "next/navigation";

import { authAppUrl, isAuthAppEnabled } from "@/lib/auth/flags";
import { getRequestOrg } from "@/lib/org-context.server";

import { LegacySsoCallback } from "./legacy-sso-callback";

export default async function SsoCallbackPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;

  // Platform host has no org slug and apps/auth has no neutral
  // /login/sso-callback surface yet — keep platform on the legacy callback
  // (Clerk's AuthenticateWithRedirectCallback) until that route ships.
  const org = await getRequestOrg();
  if (!isAuthAppEnabled || !org) return <LegacySsoCallback />;

  const returnTo = "/";
  const target = `${authAppUrl}/c/${org.slug}/login/sso-callback`;

  // Forward all incoming search params (Clerk's OAuth callback expects
  // ?code=&state=… etc.) and append our return_to.
  const forwarded = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (typeof value === "string") forwarded.set(key, value);
    else if (Array.isArray(value)) {
      // Preserve repeated params if Next has split them into an array.
      for (const v of value) forwarded.append(key, v);
    }
  }
  forwarded.set("return_to", returnTo);
  redirect(`${target}?${forwarded.toString()}`);
}
