/**
 * camp_settings read/write for the member-feature ACL. Server-only (dbAdmin).
 * Mirrors the auth-sign-in settings pattern. Missing key = enabled (default-on),
 * so the ACL is a no-op until an admin turns a feature off.
 */

import { dbAdmin } from "@playa-os/db/client";
import { campSettings } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray } from "drizzle-orm";

import { MEMBER_FEATURE_KEYS, type MemberFeatureAccess, memberFeatureSettingKey } from "./member-features";

const SETTING_KEYS = MEMBER_FEATURE_KEYS.map(memberFeatureSettingKey);

/**
 * Read the member-feature access map for an org. Returns one entry per known
 * feature; a stored "false" disables it, anything else (including missing) is
 * enabled. No auth required (server read).
 */
export async function getMemberFeatureAccess(orgId: string): Promise<MemberFeatureAccess> {
  const access: MemberFeatureAccess = {};
  for (const key of MEMBER_FEATURE_KEYS) access[key] = true;

  try {
    const rows = await dbAdmin
      .select({ key: campSettings.key, value: campSettings.value })
      .from(campSettings)
      .where(and(eq(campSettings.orgId, orgId), inArray(campSettings.key, SETTING_KEYS)));

    for (const row of rows) {
      const featureKey = row.key.replace(/^member_feature\./, "");
      if (featureKey in access) access[featureKey] = row.value !== "false";
    }
  } catch (error) {
    logError(error, { action: "getMemberFeatureAccess" });
    // Fail open: an unreadable setting keeps features enabled (current behavior).
  }

  return access;
}

/**
 * Upsert the provided feature toggles for an org. Unknown keys are ignored.
 * Call from an admin-only path. Conflict target is the (org_id, key) PK.
 */
export async function setMemberFeatureAccess(orgId: string, partial: MemberFeatureAccess): Promise<{ error?: string }> {
  try {
    const target = [campSettings.orgId, campSettings.key];
    // Upsert each key separately — Drizzle's onConflictDoUpdate set clause would
    // otherwise apply one value across a batched insert.
    await Promise.all(
      Object.entries(partial)
        .filter(([key]) => MEMBER_FEATURE_KEYS.includes(key))
        .map(([key, enabled]) => {
          const value = enabled ? "true" : "false";
          return dbAdmin
            .insert(campSettings)
            .values({ orgId, key: memberFeatureSettingKey(key), value })
            .onConflictDoUpdate({ target, set: { value } });
        }),
    );
    return {};
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Unknown error" };
  }
}
