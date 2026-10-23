import type { PlayaOSClient } from "@playaos/api-client";

import { profileHasAdminPortalAccess } from "@/lib/auth/roles";
import { type AdminNotificationPrefs, mergeAdminNotificationPrefs } from "@/lib/notifications/admin-notification-prefs";
import { createServiceClient } from "@/lib/supabase/server";
import type { TablesUpdate } from "@/types/database";

import { type PlayaosBackend, resolveBackend } from "../flag";
import { buildPushPreferences, type PushPreferenceOperations } from "./push-preferences";

export interface MemberPreferences {
  emailMarketingOptIn: boolean;
  adminNotifications?: AdminNotificationPrefs;
}
export interface PreferencesUpdate {
  emailMarketingOptIn?: boolean;
  adminNotifications?: Partial<AdminNotificationPrefs>;
}
export interface PreferencesDomain extends PushPreferenceOperations {
  get(userId: string): Promise<MemberPreferences>;
  update(userId: string, input: PreferencesUpdate): Promise<void>;
}
export class PreferencesError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

export function buildPreferencesDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("preferences"),
): PreferencesDomain {
  if (backend === "playaos") {
    return {
      ...buildPushPreferences(getClient, backend),
      async get() {
        const prefs = await getClient().members.getPreferences();
        return {
          emailMarketingOptIn: prefs.emailMarketingOptIn,
          ...(prefs.adminNotifications
            ? { adminNotifications: mergeAdminNotificationPrefs(prefs.adminNotifications) }
            : {}),
        };
      },
      async update(_userId, input) {
        await getClient().members.updatePreferences(input);
      },
    };
  }
  return {
    ...buildPushPreferences(getClient, backend),
    async get(userId) {
      const { data, error } = await createServiceClient()
        .from("profiles")
        .select("email_marketing_opt_in, admin_notification_prefs, role, admin_roles, is_developer")
        .eq("id", userId)
        .maybeSingle();
      if (error) throw new PreferencesError("Failed to fetch profile", 500);
      if (!data) throw new PreferencesError("Profile not found", 404);
      return {
        emailMarketingOptIn: data.email_marketing_opt_in ?? false,
        ...(profileHasAdminPortalAccess(data)
          ? { adminNotifications: mergeAdminNotificationPrefs(data.admin_notification_prefs) }
          : {}),
      };
    },
    async update(userId, input) {
      const client = createServiceClient();
      const patch: TablesUpdate<"profiles"> =
        input.emailMarketingOptIn === undefined
          ? {}
          : {
              email_marketing_opt_in: input.emailMarketingOptIn,
              ...(input.emailMarketingOptIn
                ? { marketing_opt_in_at: new Date().toISOString() }
                : { marketing_opt_out_at: new Date().toISOString() }),
            };
      let updatedAt: string | undefined;
      if (input.adminNotifications !== undefined) {
        const { data, error } = await client
          .from("profiles")
          .select("admin_notification_prefs, role, admin_roles, is_developer, updated_at")
          .eq("id", userId)
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new PreferencesError("Profile not found", 404);
        if (!profileHasAdminPortalAccess(data)) {
          throw new PreferencesError("Admin notification preferences require admin portal access", 403);
        }
        if (!data.updated_at) throw new Error("profile.updated_at missing");
        updatedAt = data.updated_at;
        patch.admin_notification_prefs = {
          ...mergeAdminNotificationPrefs(data.admin_notification_prefs),
          ...input.adminNotifications,
        };
      }
      let query = client.from("profiles").update(patch).eq("id", userId);
      if (updatedAt) query = query.eq("updated_at", updatedAt);
      const { data, error } = await query.select("id");
      if (error) throw error;
      if (!data?.length) throw new PreferencesError("Preferences changed while saving, please retry", 409);
    },
  };
}
