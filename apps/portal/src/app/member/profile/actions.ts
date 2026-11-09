"use server";

import { ELIGIBLE_REFERRER_ROLES } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, identifyFromDb, track } from "@playa-os/portal-data/analytics";
import {
  isEventCampLogisticsEnabled,
  loadEventCapabilityContext,
} from "@playa-os/portal-data/members/event-requirement-status";
import { setProfilePhoto } from "@playa-os/portal-data/members/profile-photo";
import { notifyAdminsOfMemberChange } from "@playa-os/portal-data/notifications/logistics";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { deleteFile, uploadFile } from "@playa-os/portal-infra/storage/client";
import { and, eq, inArray, ne } from "drizzle-orm";

import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";
import { writeOwnProfileForScope } from "@/lib/write-own-profile";

import { buildParticipationPatch, buildProfileUpdate, travelChanges } from "./profile-patch";
import { type ProfileFormData, profileSchema } from "./profile-schema";
import { randomUUID } from "node:crypto";

export type { ProfileFormData };

/**
 * Save the member's own profile for the scope the page rendered (ADR-132). `scopeToken` is the
 * page's `eventScopeToken(scope)`; it is re-authorized here, never re-read from the event cookie,
 * because another tab may have switched events since render. The profile row and the scope's
 * participation commit or roll back together (`writeOwnProfileForScope`).
 */
export async function updateProfile(data: ProfileFormData, scopeToken: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();

      const validated = profileSchema.safeParse(data);
      if (!validated.success) {
        throw new ValidationError(validated.error.issues[0].message);
      }

      const scope = await resolveRenderedEventScope(
        { orgId, profileId: userId, role },
        scopeToken,
        "mutate_own",
        // Explicit write access: an archived event is read-only (ADR-132).
        { ...MEMBER_EVENT_OPTIONS, access: "write" },
      );

      // Camp details follow the event's camp-logistics capability. This is an unlocked read,
      // outside the transaction: an admin toggling the capability mid-save can at worst let one
      // save write (or skip) the details the page rendered, which is acceptable for a display gate.
      // The annual path keeps writing every travel key, as it always has.
      const campLogistics =
        scope.kind === "event"
          ? isEventCampLogisticsEnabled(await loadEventCapabilityContext(orgId, scope.event.id))
          : true;

      const patch = buildParticipationPatch(validated.data, {
        campDetails: campLogistics,
        // Attendance is per event; an annual save drops it rather than refusing the whole save.
        attendance: scope.kind === "event",
      });
      const { preEdit, writtenKeys } = await writeOwnProfileForScope(
        { orgId, profileId: userId },
        scope,
        buildProfileUpdate(validated.data),
        patch,
      );

      // After commit: compare only what was written against the values it replaced.
      const changes = preEdit ? travelChanges(preEdit, patch, writtenKeys) : [];
      if (changes.length > 0) {
        notifyAdminsOfMemberChange({
          memberName: `${validated.data.first_name} ${validated.data.last_name}`,
          memberId: userId,
          changeType: "Travel Details",
          changeDetails: changes,
          orgId,
        });
      }

      invalidate.memberProfile();
      identifyFromDb(userId);
      track(userId, EVENTS.PROFILE_UPDATED);
    },
    { action: "updateProfile" },
  );
}

export type ProfileRecord = typeof profiles.$inferSelect;

/**
 * The member's own profile row. Takes no arguments on purpose: this is a Server Action the browser
 * can call, so it must never accept a scope. Scoped participation values come from
 * `loadProfileForScope` (`./load-profile`), which only the page calls.
 */
export async function getProfile(): Promise<ProfileRecord | null> {
  const { orgId, userId } = await requireOrgContext();
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
  });
  return profile ?? null;
}

// Alias for backward compatibility
export const getMember = getProfile;

export async function searchMembers(query: string) {
  if (query.length < 2) return [];

  const { orgId, userId } = await requireOrgContext();

  const searchResults = await dbAdmin.query.profiles.findMany({
    where: and(
      eq(profiles.orgId, orgId),
      inArray(profiles.role, [...ELIGIBLE_REFERRER_ROLES]),
      ne(profiles.id, userId),
    ),
    columns: { id: true, name: true },
    limit: 5,
  });

  // Filter by name in-app since ilike on generated columns requires raw SQL
  const filtered = searchResults.filter((p) => (p.name ?? "").toLowerCase().includes(query.toLowerCase()));

  return filtered.map((p) => ({
    id: p.id,
    displayName: p.name || "Unknown",
    fullName: p.name,
  }));
}

export async function getReferrerById(referrerUserId: string) {
  if (!referrerUserId) return null;

  const { orgId } = await requireOrgContext();

  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, referrerUserId), eq(profiles.orgId, orgId)),
    columns: { id: true, name: true },
  });

  if (!profile) return null;

  return { id: profile.id, displayName: profile.name || "Unknown", fullName: profile.name };
}

export async function uploadPhoto(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      const photo = formData.get("photo");
      if (!(photo instanceof File)) {
        throw new ValidationError("No file selected");
      }

      const file = photo;
      if (!file || file.size === 0) {
        throw new ValidationError("No file selected");
      }

      // Validate file type — only accept formats we can store with correct extensions
      const ALLOWED_MIME_TYPES: Record<string, string> = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
      };

      if (!ALLOWED_MIME_TYPES[file.type]) {
        throw new ValidationError("File must be a JPEG, PNG, or WebP image");
      }

      // Validate file size (5MB max)
      if (file.size > 5 * 1024 * 1024) {
        throw new ValidationError("File must be less than 5MB");
      }

      const fileExt = ALLOWED_MIME_TYPES[file.type];
      const key = `${userId}/${randomUUID()}.${fileExt}`;
      const bucket = "photos";

      await uploadFile(bucket, key, file, file.type);
      const result = await setProfilePhoto({ db: dbAdmin, orgId, profileId: userId, key });
      if (!result.ok) {
        // Only this unique, unreferenced upload is ours to clean up on failure.
        await deleteFile(bucket, key).catch((err) => {
          logError(err, { action: "uploadPhoto.cleanup", extra: { key } });
        });
        if (result.code === "validation") throw new ValidationError(result.error);
        throw new Error(result.error);
      }
      const publicUrl = result.value.avatarUrl;

      invalidate.memberProfile();
      track(userId, EVENTS.PROFILE_PHOTO_UPLOADED);
      return { url: publicUrl };
    },
    { action: "uploadPhoto" },
  );
}

export async function updateCommunicationPreferences(emailMarketingOptIn: boolean) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      const updateData: Record<string, unknown> = {
        emailMarketingOptIn,
      };

      // Track opt-in/opt-out timestamps for legal compliance
      if (emailMarketingOptIn) {
        updateData.marketingOptInAt = new Date().toISOString();
      } else {
        updateData.marketingOptOutAt = new Date().toISOString();
      }

      await dbAdmin
        .update(profiles)
        .set(updateData)
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));

      invalidate.memberProfile();
      track(userId, EVENTS.COMMUNICATION_PREFERENCES_UPDATED, { emailMarketingOptIn });
    },
    { action: "updateCommunicationPreferences" },
  );
}

import type { AdminNotificationPrefs } from "@/components/member/admin-notification-preferences";

export async function updateAdminNotificationPreferences(prefs: AdminNotificationPrefs) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      // Verify user is an admin
      const profile = await dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
        columns: { role: true },
      });

      if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
        throw new ForbiddenError("Not authorized");
      }

      await dbAdmin
        .update(profiles)
        .set({ adminNotificationPrefs: prefs })
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));

      invalidate.memberProfile();
    },
    { action: "updateAdminNotificationPreferences" },
  );
}
