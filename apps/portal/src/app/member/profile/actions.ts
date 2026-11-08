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
import { z } from "zod";

import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";
import { writeOwnProfileForScope } from "@/lib/write-own-profile";

import { buildParticipationPatch, buildProfileUpdate, travelChanges } from "./profile-patch";
import { randomUUID } from "node:crypto";

const ARRIVAL_AFTER_DEPARTURE = "Arrival date must be on or before departure date";
const INVALID_DATE = "Use a date in YYYY-MM-DD form";

/**
 * A calendar date in canonical `YYYY-MM-DD` form, or "" for a cleared field. Non-canonical input
 * such as "2026-9-30" is refused: the date-order check below compares strings, and Postgres would
 * cast either form to the same date, so "2026-10-01" before "2026-9-30" would pass and store an
 * inverted pair.
 */
const isoDate = z.iso.date();
const formDate = z
  .string()
  .refine((value) => value === "" || isoDate.safeParse(value).success, INVALID_DATE)
  .optional();

const profileSchema = z
  .object({
    first_name: z.string().min(1, "First name is required"),
    last_name: z.string().min(1, "Last name is required"),
    phone: z.string().optional(),
    referred_by_user_id: z.string().nullable().optional(),
    emergency_contact_name: z.string().optional(),
    emergency_contact_relationship: z.string().optional(),
    emergency_contact_phone: z.string().optional(),
    birthday: z.string().optional(),
    arrival_date: formDate,
    arrival_time: z.enum(["morning", "afternoon", "evening", ""]).optional(),
    departure_date: formDate,
    departure_time: z.enum(["morning", "afternoon", "evening", ""]).optional(),
    is_build_week: z.boolean().optional(),
    build_arrival_date: formDate,
    is_strike: z.boolean().optional(),
    transport_mode: z
      .enum(["personal_vehicle", "rv", "burner_bus", "burner_air", "private_plane", "rideshare", "other", "unsure"])
      .optional(),
    burner_bus_arrival_date: formDate,
    burner_bus_arrival_time: z.string().optional(),
    burner_air_arrival_date: formDate,
    burner_air_arrival_time: z.string().optional(),
    burner_air_departure_date: formDate,
    burner_air_departure_time: z.string().optional(),
    private_plane_arrival_date: formDate,
    private_plane_arrival_time: z.string().optional(),
    private_plane_departure_date: formDate,
    private_plane_departure_time: z.string().optional(),
    departure_transport_mode: z
      .enum(["personal_vehicle", "rv", "burner_bus", "burner_air", "private_plane", "rideshare", "other", "unsure"])
      .optional(),
    burner_bus_departure_date: formDate,
    burner_bus_departure_time: z.string().optional(),
    container_service: z.string().optional(),
    container_item_count: z.number().optional(),
    container_shipping_notes: z.string().optional(),
    dietary_restrictions: z.array(z.string()).optional(),
    other_allergies: z.string().optional(),
    has_epipen: z.boolean().optional(),
    wants_bike_rental: z.boolean().optional(),
    bike_type_preference: z.enum(["ebike", "pedal"]).optional(),
    tshirt_size: z.string().optional(),
    cook_or_clean_preference: z.enum(["cook", "clean", "no_preference"]).optional(),
    team_interests: z.array(z.string()).optional(),
    playa_name: z.string().max(50, "Playa name must be 50 characters or less").optional(),
    bio: z.string().max(500, "Bio must be 500 characters or less").optional(),
    home_city: z.string().optional(),
    social_media: z
      .object({
        instagram: z.string().optional(),
        twitter: z.string().optional(),
        tiktok: z.string().optional(),
        facebook: z.string().optional(),
      })
      .optional(),
    show_socials_in_directory: z.boolean().optional(),
    directory_name_display: z.enum(["name", "playa_name", "both"]).optional(),
    attendance_response: z.enum(["attending", "not_attending", "undecided"]).optional(),
    years_attended: z.array(z.number()).optional(),
  })
  // Both scopes reject an inverted pair before any write, with the event writer's message (N2).
  .superRefine((data, ctx) => {
    if (data.arrival_date && data.departure_date && data.arrival_date > data.departure_date) {
      ctx.addIssue({ code: "custom", message: ARRIVAL_AFTER_DEPARTURE, path: ["arrival_date"] });
    }
  });

export type ProfileFormData = z.infer<typeof profileSchema>;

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
