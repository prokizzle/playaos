import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";

import { authAppUrl } from "@/lib/auth/flags";
import { getRequestOrg } from "@/lib/org-context.server";

const waitlistEnabled = process.env.NEXT_PUBLIC_WAITLIST_ENABLED === "true";

export default async function SignUpPage() {
  // Signed-in fast path — avoids sending authenticated users to /waitlist
  // when waitlist mode is on, or wasting a roundtrip through auth.playaos.app.
  const [{ userId }, org] = await Promise.all([auth(), getRequestOrg()]);
  if (userId) redirect(org ? "/dashboard" : "/orgs");

  // Waitlist mode: send to /waitlist (its own dedicated route).
  if (waitlistEnabled) redirect("/waitlist");

  const returnTo = "/";
  const target = org ? `${authAppUrl}/c/${org.slug}/sign-up` : `${authAppUrl}/sign-up`;
  redirect(`${target}?return_to=${encodeURIComponent(returnTo)}`);
}
