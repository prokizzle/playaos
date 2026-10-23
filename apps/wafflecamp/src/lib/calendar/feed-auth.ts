import { logError } from "@/lib/errors/logger";
import { isAdminLevelRole } from "@/lib/queries";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * Validate a calendar feed token and return the admin's profile.
 * Uses service_role client so the token column is not exposed via RLS.
 * Returns null if the token is invalid or the user is not an admin.
 */
export async function validateFeedToken(token: string | null): Promise<{ userId: string } | null> {
  if (!token) return null;

  const supabase = createServiceClient();
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, role")
    .eq("calendar_feed_token", token)
    .single();

  if (error) {
    // PGRST116 (no rows) is expected for invalid tokens — don't log
    if (error.code !== "PGRST116") {
      logError(error, { action: "validateFeedToken" });
    }
    return null;
  }

  if (!profile || !isAdminLevelRole(profile.role)) return null;

  return { userId: profile.id };
}
