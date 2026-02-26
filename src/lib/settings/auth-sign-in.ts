/**
 * Google/Apple Sign-In toggles: read/write camp_settings.
 * Disabled by default. Super admins enable in Admin → Settings → Sign-in options.
 */

import { logError } from "@/lib/errors/logger";
import { createClient, createServiceClient } from "@/lib/supabase/server";

const KEY_GOOGLE = "auth_google_sign_in_enabled";
const KEY_APPLE = "auth_apple_sign_in_enabled";

export interface AuthSignInSettings {
  googleEnabled: boolean;
  appleEnabled: boolean;
}

/**
 * Read sign-in provider toggles. Uses service client so login page can read
 * without a user session. Missing key = disabled (default).
 */
export async function getAuthSignInSettings(): Promise<AuthSignInSettings> {
  const supabase = createServiceClient();
  const { data: rows, error } = await supabase
    .from("camp_settings")
    .select("key, value")
    .in("key", [KEY_GOOGLE, KEY_APPLE]);

  if (error) {
    logError(error, { action: "getAuthSignInSettings" });
    return { googleEnabled: false, appleEnabled: false };
  }

  const map = new Map((rows ?? []).map((r) => [r.key, r.value]));
  return {
    googleEnabled: map.get(KEY_GOOGLE) === "true",
    appleEnabled: map.get(KEY_APPLE) === "true",
  };
}

/**
 * Update sign-in provider toggles. Call from super_admin-only server action.
 */
export async function setAuthSignInSettings(
  settings: AuthSignInSettings,
): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.from("camp_settings").upsert(
    [
      { key: KEY_GOOGLE, value: settings.googleEnabled ? "true" : "false" },
      { key: KEY_APPLE, value: settings.appleEnabled ? "true" : "false" },
    ],
    { onConflict: "key" },
  );
  if (error) return { error: error.message };
  return {};
}
