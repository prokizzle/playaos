"use server";

import type { SupabaseClient } from "@supabase/supabase-js";

import { assertApplicationProfileSync } from "@/lib/contracts";
import type { Database } from "@/types/database";

import { getMemberDuesStatus } from "./member-dues-status";

type Client = SupabaseClient<Database>;

/**
 * Auto-activate a member's profile if their base dues are fully paid.
 *
 * Centralizes the payment→profile-status rule used by both manual payments
 * and Givebutter webhooks. Only promotes to "active" — never demotes.
 * Refunds do not change profile status (that's an admin decision).
 *
 * @param client - Supabase client instance (service role recommended)
 * @param userId - The member's profile ID
 * @param currentYear - The camp year to check dues for
 * @returns true if the profile was activated, false if no change needed
 */
export async function activateIfPaid(client: Client, userId: string, currentYear: number): Promise<boolean> {
  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("id, status")
    .eq("id", userId)
    .single();
  if (profileError) throw new Error(`Failed to read profile: ${profileError.message}`);
  if (!profile) return false;

  // Already active — no change needed
  if (profile.status === "active") return false;

  // Check if base dues are paid
  const duesStatusResult = await getMemberDuesStatus(client, userId);
  if (duesStatusResult.error) {
    throw new Error(`Failed to read dues status: ${duesStatusResult.error.message}`);
  }

  if (!duesStatusResult.data?.has_paid_base_dues) return false;

  // Precondition: only activate if application is approved
  const { data: appCheck, error: appError } = await client
    .from("applications")
    .select("status")
    .eq("user_id", userId)
    .eq("year", currentYear)
    .single();
  // PGRST116 = no application row yet → treat as "not approved". Any other error
  // is a real DB failure; throw so the webhook retries instead of silently
  // returning false and leaving a paid member un-activated with no signal.
  if (appError && appError.code !== "PGRST116") {
    throw new Error(`Failed to read application status: ${appError.message}`);
  }

  if (appCheck?.status !== "approved") return false;

  // Promote to active
  const { error: updateError } = await client.from("profiles").update({ status: "active" }).eq("id", userId);
  if (updateError) throw new Error(`Failed to activate profile: ${updateError.message}`);

  // Postcondition: verify application ↔ profile status sync
  const { data: app, error: postAppError } = await client
    .from("applications")
    .select("status")
    .eq("user_id", userId)
    .eq("year", currentYear)
    .single();
  // Same as above: a genuine DB error here must surface, not be swallowed.
  if (postAppError && postAppError.code !== "PGRST116") {
    throw new Error(`Failed to verify application status: ${postAppError.message}`);
  }

  if (app?.status) {
    assertApplicationProfileSync(app.status, "active");
  }

  return true;
}
