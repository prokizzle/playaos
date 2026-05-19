import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";

import { authAppUrl, isAuthAppEnabled } from "@/lib/auth/flags";
import { getRequestOrg } from "@/lib/org-context.server";

import { LegacyLogin } from "./legacy-login";

export async function generateMetadata(): Promise<Metadata> {
  const org = await getRequestOrg();
  return { title: org ? `Sign in | ${org.name}` : "Sign in | PlayaOS" };
}

export default async function LoginPage() {
  // Signed-in fast path runs regardless of flag state — avoids a wasted
  // round-trip through auth.playaos.app for users who already have a session.
  const [{ userId }, org] = await Promise.all([auth(), getRequestOrg()]);
  if (userId) redirect(org ? "/dashboard" : "/orgs");

  // Platform host has no org slug and apps/auth has no functional neutral
  // /login surface yet — keep platform on the legacy form until those routes ship.
  if (!isAuthAppEnabled || !org) return <LegacyLogin />;

  // Session-mode handoff: path-only return_to (sanitizeSessionRelativePath in
  // apps/auth rejects absolute URLs). Cross-host return uses the shared Clerk
  // session cookie on `.playaos.app`.
  const returnTo = "/";
  redirect(`${authAppUrl}/c/${org.slug}/login?return_to=${encodeURIComponent(returnTo)}`);
}
