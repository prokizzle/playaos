import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";

import { authAppUrl } from "@/lib/auth/flags";
import { getRequestOrg } from "@/lib/org-context.server";

export default async function LoginPage() {
  // Signed-in fast path — avoids a wasted roundtrip through auth.playaos.app.
  const [{ userId }, org] = await Promise.all([auth(), getRequestOrg()]);
  if (userId) redirect(org ? "/dashboard" : "/orgs");

  // Portal: camp-scoped login on auth.playaos.app. Platform host: the neutral
  // surface (a static info card today; future Phase will build the neutral
  // login form there). Session-mode handoff uses a path-only return_to;
  // cross-host return is implemented in apps/auth's complete page.
  const returnTo = "/";
  const target = org ? `${authAppUrl}/c/${org.slug}/login` : `${authAppUrl}/login`;
  redirect(`${target}?return_to=${encodeURIComponent(returnTo)}`);
}
