import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";

import { authAppUrl, isAuthAppEnabled } from "@/lib/auth/flags";
import { getRequestOrg } from "@/lib/org-context.server";

import { LegacySignUp } from "./legacy-sign-up";

const waitlistEnabled = process.env.NEXT_PUBLIC_WAITLIST_ENABLED === "true";

export async function generateMetadata(): Promise<Metadata> {
  if (waitlistEnabled) return { title: "Join Waitlist | PlayaOS" };
  const org = await getRequestOrg();
  return { title: org ? `Sign up | ${org.name}` : "Sign up | PlayaOS" };
}

export default async function SignUpPage() {
  // Waitlist mode short-circuits the flag-gated redirect — LegacySignUp owns
  // the waitlist render path.
  if (waitlistEnabled) return <LegacySignUp />;

  // Signed-in fast path runs regardless of flag — avoids a wasted roundtrip
  // through auth.playaos.app for users with an existing session.
  const [{ userId }, org] = await Promise.all([auth(), getRequestOrg()]);
  if (userId) redirect(org ? "/dashboard" : "/orgs");

  // Platform host has no org slug and apps/auth has no neutral /sign-up
  // surface yet — keep platform on the legacy form until that route ships.
  if (!isAuthAppEnabled || !org) return <LegacySignUp />;

  const returnTo = "/";
  redirect(`${authAppUrl}/c/${org.slug}/sign-up?return_to=${encodeURIComponent(returnTo)}`);
}
