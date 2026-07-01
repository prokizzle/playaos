"use server";

import { campHostUrl, marketingAppUrl, platformAppUrl } from "../../lib/host-url";
import { resolveDirectLoginDestination } from "../../lib/post-auth-destination";
import { getSupabaseUser } from "../../lib/supabase/server";

export type NeutralLoginRedirectResult =
  | { ok: true; redirectTo: string }
  | { ok: false; error: "not_signed_in" | "invalid_base_domain" };

export async function resolveNeutralLoginRedirect(): Promise<NeutralLoginRedirectResult> {
  const user = await getSupabaseUser();
  if (!user) return { ok: false, error: "not_signed_in" };

  const destination = await resolveDirectLoginDestination(user.id);
  if (destination.type === "dashboard") {
    const redirectTo = marketingAppUrl("/dashboard");
    return redirectTo ? { ok: true, redirectTo } : { ok: false, error: "invalid_base_domain" };
  }
  if (destination.type === "platform") {
    const redirectTo = platformAppUrl("/");
    return redirectTo ? { ok: true, redirectTo } : { ok: false, error: "invalid_base_domain" };
  }
  if (destination.type === "camp") {
    const redirectTo = campHostUrl(destination.camp.slug, "/");
    return redirectTo ? { ok: true, redirectTo } : { ok: false, error: "invalid_base_domain" };
  }
  return { ok: true, redirectTo: "/camps" };
}
