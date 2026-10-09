"use server";

import { deleteOwnAccount } from "@playa-os/portal-data/members/delete-account";
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";

import { createServerSupabaseClient } from "../../../lib/supabase/server";

const confirmationSchema = z.object({
  confirmation: z.literal("DELETE MY ACCOUNT"),
  allCamps: z.literal(true),
});
export type AccountDeletionResult = { ok: true; warning?: string } | { ok: false; error: string };

/** Session-only on purpose: failed cleanup must be retryable after memberships are inactive. */
export async function deleteAccount(input: unknown): Promise<AccountDeletionResult> {
  if (!confirmationSchema.safeParse(input).success) {
    return { ok: false, error: "Confirm deletion across all camps and type DELETE MY ACCOUNT." };
  }
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return { ok: false, error: "Sign in again to delete your account." };
  try {
    await deleteOwnAccount(user.id);
  } catch (failure) {
    Sentry.captureException(failure, { tags: { area: "auth", flow: "account-deletion" } });
    const safe =
      failure &&
      typeof failure === "object" &&
      "code" in failure &&
      failure.code === "CONFLICT" &&
      "message" in failure &&
      typeof failure.message === "string";
    return {
      ok: false,
      error: safe ? (failure.message as string) : "Account deletion is not complete. Retry here or contact support.",
    };
  }
  // Auth deletion already revoked server sessions. This clears the shared browser cookie.
  let signOutError: unknown;
  try {
    const result = await supabase.auth.signOut({ scope: "local" });
    signOutError = result.error;
  } catch (failure) {
    signOutError = failure;
  }
  if (signOutError) {
    Sentry.captureException(signOutError, { tags: { area: "auth", flow: "account-deletion-signout" } });
    return {
      ok: true,
      warning: "Your account was deleted. Close this browser window to clear its remaining session display.",
    };
  }
  return { ok: true };
}
