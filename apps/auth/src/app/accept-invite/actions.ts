"use server";

import { activateAdminInvitesForSupabaseUser } from "@playa-os/db";
import * as Sentry from "@sentry/nextjs";

import { getSupabaseUser } from "@/lib/supabase/server";

import { type NeutralLoginRedirectResult, resolveNeutralLoginRedirect } from "../login/actions";

export async function completeInviteAcceptance(): Promise<NeutralLoginRedirectResult> {
  const user = await getSupabaseUser();
  if (!user) return { ok: false, error: "not_signed_in" };

  try {
    await activateAdminInvitesForSupabaseUser({ supabaseUserId: user.id });
  } catch (err) {
    Sentry.captureException(err, { tags: { area: "auth", flow: "accept-invite" } });
  }

  return resolveNeutralLoginRedirect();
}
