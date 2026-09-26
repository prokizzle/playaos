import type { DbSchema } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

type Db = PostgresJsDatabase<DbSchema>;

export interface AdminNotificationPrefs {
  applications: boolean;
  payments: boolean;
  shifts: boolean;
  logistics: boolean;
}

export interface MemberPreferences {
  emailMarketingOptIn: boolean;
  /** Present only for admins. */
  adminNotifications?: AdminNotificationPrefs;
}

type ErrorCode = "not_found" | "forbidden" | "validation" | "internal";

type Result = { ok: true; value: MemberPreferences } | { ok: false; code: ErrorCode; error: string };

const ADMIN_ROLES = ["admin", "super_admin"];
const DEFAULT_ADMIN_PREFS: AdminNotificationPrefs = {
  applications: true,
  payments: true,
  shifts: true,
  logistics: true,
};

function isAdminRole(role: string | null | undefined): boolean {
  return role != null && ADMIN_ROLES.includes(role);
}

function toPreferences(profile: {
  emailMarketingOptIn: boolean | null;
  adminNotificationPrefs: unknown;
  role: string | null;
}): MemberPreferences {
  const value: MemberPreferences = { emailMarketingOptIn: profile.emailMarketingOptIn ?? false };
  if (isAdminRole(profile.role)) {
    const raw = (profile.adminNotificationPrefs as Partial<AdminNotificationPrefs> | null) ?? {};
    value.adminNotifications = { ...DEFAULT_ADMIN_PREFS, ...raw };
  }
  return value;
}

/** The acting member's communication + (admin) notification preferences (PLA-1262, gap G6). */
export async function getMemberPreferences(input: { db: Db; orgId: string; profileId: string }): Promise<Result> {
  try {
    const profile = await input.db.query.profiles.findFirst({
      columns: { emailMarketingOptIn: true, adminNotificationPrefs: true, role: true },
      where: and(eq(profiles.id, input.profileId), eq(profiles.orgId, input.orgId)),
    });
    if (!profile) return { ok: false, code: "not_found", error: "Profile not found" };
    return { ok: true, value: toPreferences(profile) };
  } catch (err) {
    logError(err, { action: "members/preferences-get", extra: { orgId: input.orgId, profileId: input.profileId } });
    return { ok: false, code: "internal", error: "Failed to fetch preferences" };
  }
}

/**
 * Update the acting member's preferences. `adminNotifications` is admin-only;
 * a non-admin passing it is a `forbidden`.
 */
export async function updateMemberPreferences(input: {
  db: Db;
  orgId: string;
  profileId: string;
  emailMarketingOptIn: boolean;
  adminNotifications?: AdminNotificationPrefs;
}): Promise<Result> {
  const { db, orgId, profileId, emailMarketingOptIn, adminNotifications } = input;
  try {
    const profile = await db.query.profiles.findFirst({
      columns: { emailMarketingOptIn: true, role: true },
      where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    });
    if (!profile) return { ok: false, code: "not_found", error: "Profile not found" };

    const updates: Partial<typeof profiles.$inferInsert> = {};
    // Stamp opt-in/opt-out timestamps only when the value actually changes, so an
    // unrelated PATCH (e.g. admin notifications) cannot rewrite the compliance
    // audit trail (Seer ref 17080623/0).
    if (emailMarketingOptIn !== (profile.emailMarketingOptIn ?? false)) {
      updates.emailMarketingOptIn = emailMarketingOptIn;
      if (emailMarketingOptIn) {
        updates.marketingOptInAt = new Date().toISOString();
      } else {
        updates.marketingOptOutAt = new Date().toISOString();
      }
    }

    if (adminNotifications !== undefined) {
      if (!isAdminRole(profile.role)) {
        return { ok: false, code: "forbidden", error: "Admin notification preferences require admin role" };
      }
      updates.adminNotificationPrefs = adminNotifications;
    }

    if (Object.keys(updates).length > 0) {
      const updated = await db
        .update(profiles)
        .set(updates)
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
        .returning({ id: profiles.id });
      if (!updated[0]) return { ok: false, code: "not_found", error: "Profile not found" };
    }

    return getMemberPreferences({ db, orgId, profileId });
  } catch (err) {
    logError(err, { action: "members/preferences-update", extra: { orgId, profileId } });
    return { ok: false, code: "internal", error: "Failed to update preferences" };
  }
}
