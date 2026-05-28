import "server-only";
import { createClient } from "@supabase/supabase-js";

import { getSupabaseUrl } from "./env";

export interface InviteSupabaseUserInput {
  email: string;
  redirectTo?: string;
}

export interface InvitedSupabaseUser {
  userId: string;
}

function getSupabaseSecretKey(): string {
  const value = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!value) throw new Error("SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY is required");
  return value;
}

export async function inviteSupabaseUser(input: InviteSupabaseUserInput): Promise<InvitedSupabaseUser> {
  const supabase = createClient(getSupabaseUrl(), getSupabaseSecretKey(), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await supabase.auth.admin.inviteUserByEmail(input.email, { redirectTo: input.redirectTo });
  if (error) throw new Error(`Supabase invite failed: ${error.message}`);
  if (!data.user?.id) throw new Error("Supabase invite did not return a user");
  return { userId: data.user.id };
}
