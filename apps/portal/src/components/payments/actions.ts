"use server";

import { requireOrgContext } from "@playa-os/portal-auth/context";

/**
 * profiles.email for the signed-in member, for the Givebutter checkout-email
 * notice (PLA-1055). Null when the profile has no email set — the notice just
 * doesn't render (lookup failure fails silently, checkout is never blocked).
 */
export async function getCheckoutEmail(): Promise<string | null> {
  const { email } = await requireOrgContext();
  return email ?? null;
}
