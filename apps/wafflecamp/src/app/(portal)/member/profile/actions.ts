"use server";

import { z } from "zod";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { hasAdminPortalAccess } from "@/lib/auth/roles";
import { invalidate } from "@/lib/cache";
import { ActionError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import type { AdminNotificationPrefs } from "@/lib/notifications/admin-notification-prefs";
import { getPlayaos } from "@/lib/playaos";
import { resolveBackend } from "@/lib/playaos/flag";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { getMemberToken } from "@/lib/playaos/token";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

import type { Profile } from "./profile.types";
import { type ProfileFormData, validateProfileFormData } from "./profile-form.schema";

export type { ProfileFormData } from "./profile-form.schema";

export async function updateProfile(data: ProfileFormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const validated = validateProfileFormData(data);
      if (!validated.success) {
        throw new ActionError(validated.error.issues[0]?.message ?? "Invalid profile data", "VALIDATION");
      }

      const { domains, member } = await requirePlayaosMember();
      const currentYear = await domains.members.getSelfProfileYear();
      await domains.members.updateSelfProfile(member.id, validated.data, currentYear);

      invalidate.memberProfile();
      identifyFromDb(member.id);
      track(member.id, EVENTS.PROFILE_UPDATED);
    },
    { action: "updateProfile" },
  );
}

export async function getProfile(): Promise<Profile | null> {
  const token = await getMemberToken();
  if (!token) return null;
  const domains = getPlayaos(token);
  const member = await domains.session.getCurrentMember();
  if (!member) return null;
  const year = await domains.members.getSelfProfileYear();
  return domains.members.getSelfProfile(member.id, year);
}

// Alias for backward compatibility
export const getMember = getProfile;

export async function searchMembers(query: string) {
  if (query.length < 2) return [];
  const { domains, member } = await requirePlayaosMember();
  return domains.members.searchReferrers(member.id, query);
}

export async function getReferrerById(userId: string) {
  if (!userId) return null;
  const { domains } = await requirePlayaosMember();
  return domains.members.getReferrer(userId);
}

export async function loadOriginalPhoto(): Promise<Result<{ url: string; fileName: string }>> {
  return withErrorHandling(
    async () => {
      const { domains } = await requirePlayaosMember();
      return domains.photos.selfOriginal();
    },
    { action: "loadOriginalPhoto" },
  );
}

export async function uploadPhoto(formData: FormData): Promise<Result<{ url: string }>> {
  return withErrorHandling(
    async () => {
      const { domains, member } = await requirePlayaosMember();
      const result = await domains.photos.upload(formData, member.id);
      invalidate.memberProfile();
      track(member.id, EVENTS.PROFILE_PHOTO_UPLOADED);
      return result;
    },
    { action: "uploadPhoto" },
  );
}

export async function updateCommunicationPreferences(emailMarketingOptIn: boolean): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (resolveBackend("preferences") === "playaos") {
        const { domains, member } = await requirePlayaosMember();
        await domains.preferences.update(member.id, { emailMarketingOptIn });
        invalidate.memberProfile();
        track(member.id, EVENTS.COMMUNICATION_PREFERENCES_UPDATED, { emailMarketingOptIn });
        return;
      }
      const user = await requireAuth();
      const supabase = await createClient();

      const updateData: Database["public"]["Tables"]["profiles"]["Update"] = {
        email_marketing_opt_in: emailMarketingOptIn,
        ...(emailMarketingOptIn
          ? { marketing_opt_in_at: new Date().toISOString() }
          : { marketing_opt_out_at: new Date().toISOString() }),
      };

      const { error } = await supabase.from("profiles").update(updateData).eq("id", user.id);

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.memberProfile();
      track(user.id, EVENTS.COMMUNICATION_PREFERENCES_UPDATED, { emailMarketingOptIn });
    },
    { action: "updateCommunicationPreferences" },
  );
}

const adminNotificationPrefsSchema = z.object({
  applications: z.boolean(),
  payments: z.boolean(),
  shifts: z.boolean(),
  logistics: z.boolean(),
  shiftCoverageAlerts: z.boolean(),
});

export async function updateAdminNotificationPreferences(prefs: AdminNotificationPrefs): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (resolveBackend("preferences") === "playaos") {
        const parsed = adminNotificationPrefsSchema.safeParse(prefs);
        if (!parsed.success) {
          throw new ActionError(parsed.error.issues[0]?.message ?? "Invalid preferences", "VALIDATION");
        }
        const { domains, member } = await requirePlayaosMember();
        await domains.preferences.update(member.id, {
          adminNotifications: parsed.data,
        });
        invalidate.memberProfile();
        return;
      }
      const user = await requireAuth();
      const supabase = await createClient();

      const parsed = adminNotificationPrefsSchema.safeParse(prefs);
      if (!parsed.success) {
        throw new ActionError(parsed.error.issues[0]?.message ?? "Invalid preferences", "VALIDATION");
      }

      // Verify user is an admin
      const isAdminPortal = await hasAdminPortalAccess(supabase, user.id);

      if (!isAdminPortal) {
        throw new ActionError("Not authorized", "FORBIDDEN");
      }

      const { error } = await supabase
        .from("profiles")
        .update({ admin_notification_prefs: parsed.data })
        .eq("id", user.id);

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.memberProfile();
    },
    { action: "updateAdminNotificationPreferences" },
  );
}
