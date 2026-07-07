/**
 * Google/Apple/passkey sign-in toggles: read/write camp_settings, scoped per org.
 * Disabled by default. Super admins enable in the platform org settings.
 */

import { dbAdmin } from "@playa-os/db/client";
import { campSettings } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray } from "drizzle-orm";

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
 * Read sign-in provider toggles for an org. No auth required so the login page can read.
 * Missing key = disabled (default).
 */
export async function getAuthSignInSettings(orgId: string): Promise<AuthSignInSettings> {
  try {
    const rows = await dbAdmin
      .select({ key: campSettings.key, value: campSettings.value })
      .from(campSettings)
      .where(and(eq(campSettings.orgId, orgId), inArray(campSettings.key, [KEY_GOOGLE, KEY_APPLE, KEY_PASSKEYS])));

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
 * Update sign-in provider toggles for an org. Call from a super_admin-only path.
 * Conflict target is the composite PK (org_id, key) so each org has its own row.
 */
export async function setAuthSignInSettings(orgId: string, settings: AuthSignInSettings): Promise<{ error?: string }> {
  try {
    const target = [campSettings.orgId, campSettings.key];
    // Upsert each setting individually — Drizzle's onConflictDoUpdate set clause applies the
    // same value to all rows in a batch insert, so we run them separately.
    await Promise.all([
      dbAdmin
        .insert(campSettings)
        .values({ orgId, key: KEY_GOOGLE, value: settings.googleEnabled ? "true" : "false" })
        .onConflictDoUpdate({ target, set: { value: settings.googleEnabled ? "true" : "false" } }),
      dbAdmin
        .insert(campSettings)
        .values({ orgId, key: KEY_APPLE, value: settings.appleEnabled ? "true" : "false" })
        .onConflictDoUpdate({ target, set: { value: settings.appleEnabled ? "true" : "false" } }),
      dbAdmin
        .insert(campSettings)
        .values({ orgId, key: KEY_PASSKEYS, value: settings.passkeysEnabled ? "true" : "false" })
        .onConflictDoUpdate({ target, set: { value: settings.passkeysEnabled ? "true" : "false" } }),
    ]);
    return {};
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Unknown error" };
  }
}
