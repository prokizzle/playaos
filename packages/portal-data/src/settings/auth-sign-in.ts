/**
 * Google/Apple Sign-In toggles: read/write camp_settings.
 * Disabled by default. Super admins enable in Admin → Settings → Sign-in options.
 */

import { db } from "@playa-os/db/client";
import { campSettings } from "@playa-os/db/schema";
import { getDefaultOrgId } from "@playa-os/portal-auth/context";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { inArray } from "drizzle-orm";

const KEY_GOOGLE = "auth_google_sign_in_enabled";
const KEY_APPLE = "auth_apple_sign_in_enabled";
const KEY_PASSKEYS = "auth_passkeys_enabled";

export interface AuthSignInSettings {
  googleEnabled: boolean;
  appleEnabled: boolean;
  /** Passkeys (WebAuthn). Feature-flagged until provider support is finalized. */
  passkeysEnabled: boolean;
}

/**
 * Read sign-in provider toggles. No auth required so login page can read.
 * Missing key = disabled (default).
 */
export async function getAuthSignInSettings(): Promise<AuthSignInSettings> {
  try {
    const rows = await db
      .select({ key: campSettings.key, value: campSettings.value })
      .from(campSettings)
      .where(inArray(campSettings.key, [KEY_GOOGLE, KEY_APPLE, KEY_PASSKEYS]));

    const map = new Map(rows.map((r) => [r.key, r.value]));
    return {
      googleEnabled: map.get(KEY_GOOGLE) === "true",
      appleEnabled: map.get(KEY_APPLE) === "true",
      passkeysEnabled: map.get(KEY_PASSKEYS) === "true",
    };
  } catch (error) {
    logError(error, { action: "getAuthSignInSettings" });
    return { googleEnabled: false, appleEnabled: false, passkeysEnabled: false };
  }
}

/**
 * Update sign-in provider toggles. Call from super_admin-only server action.
 */
export async function setAuthSignInSettings(settings: AuthSignInSettings): Promise<{ error?: string }> {
  try {
    const orgId = await getDefaultOrgId();
    // Upsert each setting individually — Drizzle's onConflictDoUpdate set
    // clause applies the same value to all rows in a batch insert, so we
    // run them separately to ensure each key gets its own value.
    await Promise.all([
      db
        .insert(campSettings)
        .values({ orgId, key: KEY_GOOGLE, value: settings.googleEnabled ? "true" : "false" })
        .onConflictDoUpdate({
          target: campSettings.key,
          set: { value: settings.googleEnabled ? "true" : "false" },
        }),
      db
        .insert(campSettings)
        .values({ orgId, key: KEY_APPLE, value: settings.appleEnabled ? "true" : "false" })
        .onConflictDoUpdate({
          target: campSettings.key,
          set: { value: settings.appleEnabled ? "true" : "false" },
        }),
      db
        .insert(campSettings)
        .values({ orgId, key: KEY_PASSKEYS, value: settings.passkeysEnabled ? "true" : "false" })
        .onConflictDoUpdate({
          target: campSettings.key,
          set: { value: settings.passkeysEnabled ? "true" : "false" },
        }),
    ]);

    return {};
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Unknown error" };
  }
}
