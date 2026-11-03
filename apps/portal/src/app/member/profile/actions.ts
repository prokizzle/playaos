"use server";

import { ELIGIBLE_REFERRER_ROLES } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, identifyFromDb, track } from "@playa-os/portal-data/analytics";
import {
  getMemberEventReadiness,
  setMemberEventAttendance,
  updateMemberCampParticipationDetails,
  updateMemberEventAttendanceWindow,
} from "@playa-os/portal-data/members/event-readiness";
import { setProfilePhoto } from "@playa-os/portal-data/members/profile-photo";
import { notifyAdminsOfMemberChange } from "@playa-os/portal-data/notifications/logistics";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { getCampYear, getYearsAttended, upsertCampYear } from "@playa-os/portal-data/queries/camp-years";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { deleteFile, uploadFile } from "@playa-os/portal-infra/storage/client";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";

import { getRequestEventContext, resolveRenderedEvent } from "@/lib/request-event-context";

import type { Profile } from "./profile.types";
import { mergeProfileWithCampYear } from "./profile-transforms";
import { randomUUID } from "node:crypto";

const profileSchema = z.object({
  first_name: z.string().min(1, "First name is required"),
  last_name: z.string().min(1, "Last name is required"),
  phone: z.string().optional(),
  referred_by_user_id: z.string().nullable().optional(),
  emergency_contact_name: z.string().optional(),
  emergency_contact_relationship: z.string().optional(),
  emergency_contact_phone: z.string().optional(),
  birthday: z.string().optional(),
  arrival_date: z.string().optional(),
  arrival_time: z.enum(["morning", "afternoon", "evening", ""]).optional(),
  departure_date: z.string().optional(),
  departure_time: z.enum(["morning", "afternoon", "evening", ""]).optional(),
  is_build_week: z.boolean().optional(),
  build_arrival_date: z.string().optional(),
  is_strike: z.boolean().optional(),
  transport_mode: z
    .enum(["personal_vehicle", "rv", "burner_bus", "burner_air", "private_plane", "rideshare", "other", "unsure"])
    .optional(),
  burner_bus_arrival_date: z.string().optional(),
  burner_bus_arrival_time: z.string().optional(),
  burner_air_arrival_date: z.string().optional(),
  burner_air_arrival_time: z.string().optional(),
  burner_air_departure_date: z.string().optional(),
  burner_air_departure_time: z.string().optional(),
  private_plane_arrival_date: z.string().optional(),
  private_plane_arrival_time: z.string().optional(),
  private_plane_departure_date: z.string().optional(),
  private_plane_departure_time: z.string().optional(),
  departure_transport_mode: z
    .enum(["personal_vehicle", "rv", "burner_bus", "burner_air", "private_plane", "rideshare", "other", "unsure"])
    .optional(),
  burner_bus_departure_date: z.string().optional(),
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
});

export type ProfileFormData = z.infer<typeof profileSchema>;

export async function updateProfile(data: ProfileFormData, renderedEventId?: string | null) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();

      const validated = profileSchema.safeParse(data);
      if (!validated.success) {
        throw new ValidationError(validated.error.issues[0].message);
      }

      const currentYear = await getActiveCampYear(orgId);
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        "mutate_own",
      );
      if (validated.data.attendance_response && !selectedEvent) {
        throw new ValidationError("Select an event before updating attendance");
      }
      // Fetch old profile and camp year to detect logistics field changes
      const [oldProfile, oldCampYear, eventReadiness] = await Promise.all([
        dbAdmin.query.profiles.findFirst({
          where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
        }),
        getCampYear(userId, currentYear, orgId),
        selectedEvent
          ? getMemberEventReadiness({ orgId, eventId: selectedEvent.id, profileId: userId })
          : Promise.resolve(null),
      ]);

      // Write profile-only fields and year-scoped fields in parallel
      const profileUpdateResult = dbAdmin
        .update(profiles)
        .set({
          firstName: validated.data.first_name,
          lastName: validated.data.last_name,
          phone: validated.data.phone || null,
          emergencyContactName: validated.data.emergency_contact_name || null,
          emergencyContactRelationship: validated.data.emergency_contact_relationship || null,
          emergencyContactPhone: validated.data.emergency_contact_phone || null,
          birthday: validated.data.birthday || null,
          dietaryRestrictions: validated.data.dietary_restrictions || [],
          otherAllergies: validated.data.other_allergies || null,
          hasEpipen: validated.data.has_epipen || false,
          tshirtSize: validated.data.tshirt_size || null,
          teamInterests: validated.data.team_interests || [],
          playaName: validated.data.playa_name || null,
          bio: validated.data.bio || null,
          homeCity: validated.data.home_city || null,
          referredByUserId: validated.data.referred_by_user_id || null,
          socialMedia: validated.data.social_media || null,
          showSocialsInDirectory: validated.data.show_socials_in_directory || false,
          directoryNameDisplay: validated.data.directory_name_display || "name",
        })
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));

      const campYearFields = {
        arrivalDate: validated.data.arrival_date || null,
        arrivalTime: validated.data.arrival_time || null,
        departureDate: validated.data.departure_date || null,
        departureTime: validated.data.departure_time || null,
        isBuildWeek: validated.data.is_build_week || false,
        buildArrivalDate: validated.data.build_arrival_date || null,
        isStrike: validated.data.is_strike || false,
        transportMode: validated.data.transport_mode === "unsure" ? null : validated.data.transport_mode || null,
        burnerBusArrivalDate: validated.data.burner_bus_arrival_date || null,
        burnerBusArrivalTime: validated.data.burner_bus_arrival_time || null,
        burnerAirArrivalDate: validated.data.burner_air_arrival_date || null,
        burnerAirArrivalTime: validated.data.burner_air_arrival_time || null,
        burnerAirDepartureDate: validated.data.burner_air_departure_date || null,
        burnerAirDepartureTime: validated.data.burner_air_departure_time || null,
        privatePlaneArrivalDate: validated.data.private_plane_arrival_date || null,
        privatePlaneArrivalTime: validated.data.private_plane_arrival_time || null,
        privatePlaneDepartureDate: validated.data.private_plane_departure_date || null,
        privatePlaneDepartureTime: validated.data.private_plane_departure_time || null,
        departureTransportMode:
          validated.data.departure_transport_mode === "unsure" ? null : validated.data.departure_transport_mode || null,
        burnerBusDepartureDate: validated.data.burner_bus_departure_date || null,
        burnerBusDepartureTime: validated.data.burner_bus_departure_time || null,
        containerService: validated.data.container_service || null,
        containerItemCount: validated.data.container_item_count || 0,
        containerShippingNotes: validated.data.container_shipping_notes || null,
        wantsBikeRental: validated.data.wants_bike_rental || false,
        bikeTypePreference: validated.data.bike_type_preference || null,
        cookOrCleanPreference: validated.data.cook_or_clean_preference || null,
      };

      const campYearUpdateResult = selectedEvent
        ? Promise.resolve()
        : upsertCampYear(userId, currentYear, orgId, campYearFields);
      const eventAttendanceWindowUpdate = selectedEvent
        ? updateMemberEventAttendanceWindow({
            orgId,
            eventId: selectedEvent.id,
            profileId: userId,
            arrivalDate: validated.data.arrival_date || null,
            departureDate: validated.data.departure_date || null,
          })
        : Promise.resolve();
      const eventCampDetailsUpdate =
        selectedEvent && eventReadiness?.campLogisticsEnabled
          ? updateMemberCampParticipationDetails({
              orgId,
              eventId: selectedEvent.id,
              profileId: userId,
              details: {
                arrivalTime: validated.data.arrival_time || null,
                departureTime: validated.data.departure_time || null,
                isBuildCrew: validated.data.is_build_week || false,
                buildArrivalDate: validated.data.build_arrival_date || null,
                isStrikeCrew: validated.data.is_strike || false,
                transportMode:
                  validated.data.transport_mode === "unsure" ? null : validated.data.transport_mode || null,
                burnerBusArrivalDate: validated.data.burner_bus_arrival_date || null,
                burnerBusArrivalTime: validated.data.burner_bus_arrival_time || null,
                burnerAirArrivalDate: validated.data.burner_air_arrival_date || null,
                burnerAirArrivalTime: validated.data.burner_air_arrival_time || null,
                privatePlaneArrivalDate: validated.data.private_plane_arrival_date || null,
                privatePlaneArrivalTime: validated.data.private_plane_arrival_time || null,
                departureTransportMode:
                  validated.data.departure_transport_mode === "unsure"
                    ? null
                    : validated.data.departure_transport_mode || null,
                burnerBusDepartureDate: validated.data.burner_bus_departure_date || null,
                burnerBusDepartureTime: validated.data.burner_bus_departure_time || null,
                burnerAirDepartureDate: validated.data.burner_air_departure_date || null,
                burnerAirDepartureTime: validated.data.burner_air_departure_time || null,
                privatePlaneDepartureDate: validated.data.private_plane_departure_date || null,
                privatePlaneDepartureTime: validated.data.private_plane_departure_time || null,
                containerService: validated.data.container_service || null,
                containerItemCount: validated.data.container_item_count || 0,
                containerShippingNotes: validated.data.container_shipping_notes || null,
                wantsBikeRental: validated.data.wants_bike_rental || false,
                bikeTypePreference: validated.data.bike_type_preference || null,
                cookOrCleanPreference: validated.data.cook_or_clean_preference || null,
              },
            })
          : Promise.resolve();

      await Promise.all([
        profileUpdateResult,
        campYearUpdateResult,
        eventAttendanceWindowUpdate,
        eventCampDetailsUpdate,
      ]);
      if (selectedEvent && validated.data.attendance_response) {
        await setMemberEventAttendance({
          orgId,
          eventId: selectedEvent.id,
          profileId: userId,
          attendanceResponse: validated.data.attendance_response,
        });
      }

      // Detect logistics field changes and notify admins
      if (oldProfile) {
        const old = {
          ...oldProfile,
          ...(selectedEvent && eventReadiness
            ? {
                arrivalDate: eventReadiness.participation.arrivalDate,
                arrivalTime: eventReadiness.campDetails?.arrivalTime,
                departureDate: eventReadiness.participation.departureDate,
                departureTime: eventReadiness.campDetails?.departureTime,
                isBuildWeek: eventReadiness.campDetails?.isBuildCrew,
                buildArrivalDate: eventReadiness.campDetails?.buildArrivalDate,
                isStrike: eventReadiness.campDetails?.isStrikeCrew,
                transportMode: eventReadiness.campDetails?.transportMode,
                burnerBusArrivalDate: eventReadiness.campDetails?.burnerBusArrivalDate,
                burnerBusArrivalTime: eventReadiness.campDetails?.burnerBusArrivalTime,
                burnerAirArrivalDate: eventReadiness.campDetails?.burnerAirArrivalDate,
                burnerAirArrivalTime: eventReadiness.campDetails?.burnerAirArrivalTime,
                privatePlaneArrivalDate: eventReadiness.campDetails?.privatePlaneArrivalDate,
                privatePlaneArrivalTime: eventReadiness.campDetails?.privatePlaneArrivalTime,
                departureTransportMode: eventReadiness.campDetails?.departureTransportMode,
                burnerBusDepartureDate: eventReadiness.campDetails?.burnerBusDepartureDate,
                burnerBusDepartureTime: eventReadiness.campDetails?.burnerBusDepartureTime,
                burnerAirDepartureDate: eventReadiness.campDetails?.burnerAirDepartureDate,
                burnerAirDepartureTime: eventReadiness.campDetails?.burnerAirDepartureTime,
                privatePlaneDepartureDate: eventReadiness.campDetails?.privatePlaneDepartureDate,
                privatePlaneDepartureTime: eventReadiness.campDetails?.privatePlaneDepartureTime,
                containerService: eventReadiness.campDetails?.containerService,
                containerItemCount: eventReadiness.campDetails?.containerItemCount,
                containerShippingNotes: eventReadiness.campDetails?.containerShippingNotes,
                wantsBikeRental: eventReadiness.campDetails?.wantsBikeRental,
                bikeTypePreference: eventReadiness.campDetails?.bikeTypePreference,
                cookOrCleanPreference: eventReadiness.campDetails?.cookOrCleanPreference,
              }
            : (oldCampYear ?? {})),
        } as Record<string, unknown>;
        const logisticsFields = [
          { key: "arrivalDate", label: "Arrival date" },
          { key: "arrivalTime", label: "Arrival time" },
          { key: "departureDate", label: "Departure date" },
          { key: "departureTime", label: "Departure time" },
          { key: "isBuildWeek", label: "Build week" },
          { key: "buildArrivalDate", label: "Build week arrival date" },
          { key: "isStrike", label: "Strike" },
          { key: "transportMode", label: "Transport mode" },
          { key: "burnerBusArrivalDate", label: "Burner Bus arrival date" },
          { key: "burnerBusArrivalTime", label: "Burner Bus arrival time" },
          { key: "burnerAirArrivalDate", label: "Burner Air arrival date" },
          { key: "burnerAirArrivalTime", label: "Burner Air arrival time" },
          { key: "burnerAirDepartureDate", label: "Burner Air departure date" },
          { key: "burnerAirDepartureTime", label: "Burner Air departure time" },
          { key: "privatePlaneArrivalDate", label: "Private Plane arrival date" },
          { key: "privatePlaneArrivalTime", label: "Private Plane arrival time" },
          { key: "privatePlaneDepartureDate", label: "Private Plane departure date" },
          { key: "privatePlaneDepartureTime", label: "Private Plane departure time" },
          { key: "departureTransportMode", label: "Departure transport mode" },
          { key: "burnerBusDepartureDate", label: "Burner Bus departure date" },
          { key: "burnerBusDepartureTime", label: "Burner Bus departure time" },
        ] as const;

        const changes: string[] = [];
        const updated = validated.data as Record<string, unknown>;
        // Map from camelCase (Drizzle) to snake_case (form data) for comparison
        const camelToSnake: Record<string, string> = {
          arrivalDate: "arrival_date",
          arrivalTime: "arrival_time",
          departureDate: "departure_date",
          departureTime: "departure_time",
          isBuildWeek: "is_build_week",
          buildArrivalDate: "build_arrival_date",
          isStrike: "is_strike",
          transportMode: "transport_mode",
          burnerBusArrivalDate: "burner_bus_arrival_date",
          burnerBusArrivalTime: "burner_bus_arrival_time",
          burnerAirArrivalDate: "burner_air_arrival_date",
          burnerAirArrivalTime: "burner_air_arrival_time",
          burnerAirDepartureDate: "burner_air_departure_date",
          burnerAirDepartureTime: "burner_air_departure_time",
          privatePlaneArrivalDate: "private_plane_arrival_date",
          privatePlaneArrivalTime: "private_plane_arrival_time",
          privatePlaneDepartureDate: "private_plane_departure_date",
          privatePlaneDepartureTime: "private_plane_departure_time",
          departureTransportMode: "departure_transport_mode",
          burnerBusDepartureDate: "burner_bus_departure_date",
          burnerBusDepartureTime: "burner_bus_departure_time",
        };
        for (const { key, label } of logisticsFields) {
          const oldVal = old[key] ?? null;
          const snakeKey = camelToSnake[key] ?? key;
          const newVal = updated[snakeKey] ?? null;
          // Normalize falsy values to null for comparison
          const normalizedOld = oldVal === false || oldVal === "" ? null : oldVal;
          const normalizedNew = newVal === false || newVal === "" ? null : newVal;
          if (String(normalizedOld) !== String(normalizedNew)) {
            changes.push(`${label}: ${normalizedOld || "not set"} → ${normalizedNew || "not set"}`);
          }
        }

        if (changes.length > 0) {
          notifyAdminsOfMemberChange({
            memberName: `${validated.data.first_name} ${validated.data.last_name}`,
            memberId: userId,
            changeType: "Travel Details",
            changeDetails: changes,
            orgId,
          });
        }
      }

      invalidate.memberProfile();
      identifyFromDb(userId);
      track(userId, EVENTS.PROFILE_UPDATED);
    },
    { action: "updateProfile" },
  );
}

export async function getProfile(): Promise<Profile | null> {
  const { orgId, userId, role } = await requireOrgContext();

  const currentYear = await getActiveCampYear(orgId);
  const selectedEvent = await getRequestEventContext({ orgId, profileId: userId, role }, "read_member_event");
  const [profile, campYear, yearsAttended, eventReadiness] = await Promise.all([
    dbAdmin.query.profiles.findFirst({
      where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
    }),
    getCampYear(userId, currentYear, orgId),
    getYearsAttended(userId, orgId),
    selectedEvent
      ? getMemberEventReadiness({ orgId, eventId: selectedEvent.id, profileId: userId })
      : Promise.resolve(null),
  ]);

  if (!profile) return null;
  const mergedProfile = mergeProfileWithCampYear(profile, campYear, yearsAttended);
  if (!selectedEvent) return mergedProfile as Profile;

  const details = eventReadiness?.campDetails;
  return {
    ...mergedProfile,
    attendance_response: eventReadiness?.participation.attendanceResponse ?? null,
    is_attending_this_year: eventReadiness?.participation.attendanceResponse === "attending",
    camp_logistics_enabled: eventReadiness?.campLogisticsEnabled ?? false,
    event_name: selectedEvent.name,
    event_year: selectedEvent.startDate ? Number(selectedEvent.startDate.slice(0, 4)) : null,
    arrival_date: eventReadiness?.participation.arrivalDate ?? null,
    arrival_time: details?.arrivalTime ?? null,
    departure_date: eventReadiness?.participation.departureDate ?? null,
    departure_time: details?.departureTime ?? null,
    is_build_week: details?.isBuildCrew ?? false,
    build_arrival_date: details?.buildArrivalDate ?? null,
    is_strike: details?.isStrikeCrew ?? false,
    transport_mode: details?.transportMode ?? null,
    burner_bus_arrival_date: details?.burnerBusArrivalDate ?? null,
    burner_bus_arrival_time: details?.burnerBusArrivalTime ?? null,
    burner_air_arrival_date: details?.burnerAirArrivalDate ?? null,
    burner_air_arrival_time: details?.burnerAirArrivalTime ?? null,
    private_plane_arrival_date: details?.privatePlaneArrivalDate ?? null,
    private_plane_arrival_time: details?.privatePlaneArrivalTime ?? null,
    departure_transport_mode: details?.departureTransportMode ?? null,
    burner_bus_departure_date: details?.burnerBusDepartureDate ?? null,
    burner_bus_departure_time: details?.burnerBusDepartureTime ?? null,
    burner_air_departure_date: details?.burnerAirDepartureDate ?? null,
    burner_air_departure_time: details?.burnerAirDepartureTime ?? null,
    private_plane_departure_date: details?.privatePlaneDepartureDate ?? null,
    private_plane_departure_time: details?.privatePlaneDepartureTime ?? null,
    container_service: details?.containerService ?? null,
    container_item_count: details?.containerItemCount ?? 0,
    container_shipping_notes: details?.containerShippingNotes ?? null,
    wants_bike_rental: details?.wantsBikeRental ?? false,
    bike_type_preference: details?.bikeTypePreference ?? null,
    cook_or_clean_preference: details?.cookOrCleanPreference ?? null,
  } as Profile;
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
