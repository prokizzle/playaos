import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { getSupabaseUrl } from "./env";

export interface InviteSupabaseUserInput {
  email: string;
  redirectTo?: string;
}

export interface InvitedSupabaseUser {
  userId: string;
  /** True when the email already had an auth.users row and we linked it instead of creating one. */
  existed: boolean;
}

function getSupabaseSecretKey(): string {
  const value = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!value) throw new Error("SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY is required");
  return value;
}

// inviteUserByEmail rejects an email that already has an auth.users row. A human
// can legitimately be invited into a second org (profiles are per-org, keyed by
// (supabase_user_id, org_id)), so a duplicate is a LINK — reuse the existing user
// — not a hard failure.
function isAlreadyRegistered(message: string | undefined): boolean {
  const m = (message ?? "").toLowerCase();
  return m.includes("already") || m.includes("registered") || m.includes("exists");
}

// generateLink(magiclink) returns the existing user WITHOUT sending an email (we
// discard the returned link). It would only create a user for a brand-new email,
// which can't happen here — we reach this after a duplicate error.
async function findExistingUserId(supabase: SupabaseClient, email: string): Promise<string | null> {
  const { data, error } = await supabase.auth.admin.generateLink({ type: "magiclink", email });
  if (error) return null;
  return data.user?.id ?? null;
}

// The Supabase invite email can't be re-sent to a registered user, so notify the
// linked user with a magic-link sign-in email instead. Best-effort: callers ignore
// rejections so a notification failure never fails the (already successful) link.
async function notifyExistingUser(supabase: SupabaseClient, email: string, redirectTo: string | undefined) {
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: redirectTo },
  });
  if (error) throw new Error(error.message);
}

export async function inviteSupabaseUser(input: InviteSupabaseUserInput): Promise<InvitedSupabaseUser> {
  if (process.env.PLAYAOS_DEMO_MODE === "1") {
    throw new Error("External Auth email is disabled in demo mode");
  }

  const supabase = createClient(getSupabaseUrl(), getSupabaseSecretKey(), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await supabase.auth.admin.inviteUserByEmail(input.email, { redirectTo: input.redirectTo });

  if (!error) {
    if (!data.user?.id) throw new Error("Supabase invite did not return a user");
    return { userId: data.user.id, existed: false };
  }

  if (!isAlreadyRegistered(error.message)) {
    throw new Error(`Supabase invite failed: ${error.message}`);
  }

  // Already-registered → link the existing user into the new org and notify them.
  const existingId = await findExistingUserId(supabase, input.email);
  if (!existingId) {
    throw new Error("Supabase invite failed: user already exists but could not be resolved");
  }
  await notifyExistingUser(supabase, input.email, input.redirectTo).catch(() => {
    // best-effort notification; the link already succeeded
  });
  return { userId: existingId, existed: true };
}
