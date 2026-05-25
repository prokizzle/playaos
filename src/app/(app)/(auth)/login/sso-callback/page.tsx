import { redirect } from "next/navigation";

import { authAppUrl } from "@/lib/auth/flags";
import { getRequestOrg } from "@/lib/org-context.server";

export default async function SsoCallbackPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const org = await getRequestOrg();
  const returnTo = "/";
  const target = org ? `${authAppUrl}/c/${org.slug}/login/sso-callback` : `${authAppUrl}/login/sso-callback`;

  // Forward Supabase OAuth callback params (?code=&state=…) plus return_to.
  const forwarded = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (typeof value === "string") forwarded.set(key, value);
    else if (Array.isArray(value)) for (const v of value) forwarded.append(key, v);
  }
  forwarded.set("return_to", returnTo);
  redirect(`${target}?${forwarded.toString()}`);
}
