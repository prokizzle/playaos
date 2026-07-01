import { cache } from "react";

import { redirect } from "next/navigation";

import { type GlobalAccount, getOrCreateGlobalAccount } from "@playa-os/db";

import { getMarketingLoginUrl } from "@/lib/marketing/app-url";

import { createDashboardSupabaseClient } from "./supabase-server";

/**
 * Resolve the signed-in public (gift-layer) account for a dashboard RSC or
 * server action. Redirects to the canonical auth login when there's no valid
 * session, or to the marketing homepage for deactivated accounts (redirecting
 * to the auth login would loop since the auth app auto-forwards signed-in
 * users back to the dashboard). Read-or-creates the `global_accounts` row so
 * the dashboard works on a first visit. Wrapped in React `cache` so the layout
 * + page in one render share a single session check + upsert.
 */
export const requirePublicAccount = cache(async (): Promise<GlobalAccount> => {
  const supabase = await createDashboardSupabaseClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    redirect(getMarketingLoginUrl());
  }
  const account = await getOrCreateGlobalAccount({ id: data.user.id, email: data.user.email ?? null });
  if (account.status !== "active") {
    redirect("/");
  }
  return account;
});
