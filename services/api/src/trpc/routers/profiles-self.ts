import { memberCampYears, profiles } from "@playa-os/db";
import { TRPCError } from "@trpc/server";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";

import { ForbiddenError } from "../../lib/errors";
import { protectedProcedure } from "../trpc";
import { getActiveCampYear, upsertCampYear } from "./shared/camp-year";
import { profileFormDataSchema } from "./shared/profile-schemas";

/**
 * Member self-service profile procedures, extracted from the profiles router
 * (PLA-916) so it stays a thin composer. These are spread into profilesRouter
 * unchanged, so every procedure name/path is identical to before.
 *
 * Source: src/app/(app)/(portal)/member/profile/actions.ts
 */
export const profileSelfProcedures = {
  /** Port from member/profile/actions.ts — updateProfile (self) */
  updateSelf: protectedProcedure.input(profileFormDataSchema).mutation(async ({ input, ctx }) => {
    const userId = ctx.profileId;
    if (!userId) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
    }

    const currentYear = await getActiveCampYear(ctx.dbAdmin, ctx.orgId);

    // Write profile-only fields
    await ctx.dbAdmin
      .update(profiles)
      .set({
        firstName: input.first_name,
        lastName: input.last_name,
        phone: input.phone || null,
        emergencyContactName: input.emergency_contact_name || null,
        emergencyContactRelationship: input.emergency_contact_relationship || null,
        emergencyContactPhone: input.emergency_contact_phone || null,
        birthday: input.birthday || null,
        dietaryRestrictions: input.dietary_restrictions || [],
        otherAllergies: input.other_allergies || null,
        hasEpipen: input.has_epipen || false,
        tshirtSize: input.tshirt_size || null,
        teamInterests: input.team_interests || [],
        adminTitle: input.admin_title || null,
        playaName: input.playa_name || null,
        bio: input.bio || null,
        homeCity: input.home_city || null,
        referredByUserId: input.referred_by_user_id || null,
        socialMedia: input.social_media || null,
        showSocialsInDirectory: input.show_socials_in_directory || false,
        directoryNameDisplay: input.directory_name_display || "name",
      })
      .where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId)));

    // Write year-scoped fields
    await upsertCampYear(ctx.dbAdmin, userId, currentYear, ctx.orgId, {
      arrivalDate: input.arrival_date || null,
      arrivalTime: input.arrival_time || null,
      departureDate: input.departure_date || null,
      departureTime: input.departure_time || null,
      isBuildWeek: input.is_build_week || false,
      buildArrivalDate: input.build_arrival_date || null,
      isStrike: input.is_strike || false,
      transportMode: input.transport_mode === "unsure" ? null : input.transport_mode || null,
      burnerBusArrivalDate: input.burner_bus_arrival_date || null,
      burnerBusArrivalTime: input.burner_bus_arrival_time || null,
      burnerAirArrivalDate: input.burner_air_arrival_date || null,
      burnerAirArrivalTime: input.burner_air_arrival_time || null,
      burnerAirDepartureDate: input.burner_air_departure_date || null,
      burnerAirDepartureTime: input.burner_air_departure_time || null,
      privatePlaneArrivalDate: input.private_plane_arrival_date || null,
      privatePlaneArrivalTime: input.private_plane_arrival_time || null,
      privatePlaneDepartureDate: input.private_plane_departure_date || null,
      privatePlaneDepartureTime: input.private_plane_departure_time || null,
      departureTransportMode:
        input.departure_transport_mode === "unsure" ? null : input.departure_transport_mode || null,
      burnerBusDepartureDate: input.burner_bus_departure_date || null,
      burnerBusDepartureTime: input.burner_bus_departure_time || null,
      containerService: input.container_service || null,
      containerItemCount: input.container_item_count || 0,
      containerShippingNotes: input.container_shipping_notes || null,
      wantsBikeRental: input.wants_bike_rental || false,
      bikeTypePreference: input.bike_type_preference || null,
      cookOrCleanPreference: input.cook_or_clean_preference || null,
      attendanceResponse: input.attendance_response,
    });
  }),

  /** Port from member/profile/actions.ts — getProfile (self) */
  getSelf: protectedProcedure.query(async ({ ctx }) => {
    const userId = ctx.profileId;
    if (!userId) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
    }

    const currentYear = await getActiveCampYear(ctx.dbAdmin, ctx.orgId);

    const [[profile], [campYear], yearsAttendedRows] = await Promise.all([
      ctx.dbAdmin
        .select()
        .from(profiles)
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId)))
        .limit(1),
      ctx.dbAdmin
        .select()
        .from(memberCampYears)
        .where(
          and(
            eq(memberCampYears.userId, userId),
            eq(memberCampYears.year, currentYear),
            eq(memberCampYears.orgId, ctx.orgId),
          ),
        )
        .limit(1),
      ctx.dbAdmin
        .select({ year: memberCampYears.year })
        .from(memberCampYears)
        .where(and(eq(memberCampYears.userId, userId), eq(memberCampYears.orgId, ctx.orgId)))
        .orderBy(memberCampYears.year),
    ]);

    if (!profile) return null;

    const attendanceResponse = (campYear as Record<string, unknown> | undefined)?.attendanceResponse ?? null;
    const yearsAttended = yearsAttendedRows.map((r) => r.year);

    return {
      ...profile,
      // campYear is undefined when there's no member_camp_years row for the
      // active year yet; default to {} so the spread is a no-op.
      ...(campYear ?? {}),
      attendance_response: attendanceResponse,
      is_attending_this_year: attendanceResponse === "attending",
      years_attended: yearsAttended,
    };
  }),

  /** Port from member/profile/actions.ts — searchMembers */
  search: protectedProcedure.input(z.object({ query: z.string().min(2) })).query(async ({ input, ctx }) => {
    const userId = ctx.profileId;

    const whereConditions = [eq(profiles.orgId, ctx.orgId), inArray(profiles.status, ["active", "pending"])];

    if (userId) {
      whereConditions.push(ne(profiles.id, userId));
    }

    const searchResults = await ctx.dbAdmin
      .select({ id: profiles.id, name: profiles.name })
      .from(profiles)
      .where(and(...whereConditions))
      .limit(50);

    // Filter by name in-app since ilike on generated columns requires raw SQL
    const filtered = searchResults.filter((p) => (p.name ?? "").toLowerCase().includes(input.query.toLowerCase()));

    return filtered.slice(0, 5).map((p) => ({
      id: p.id,
      displayName: p.name || "Unknown",
      fullName: p.name,
    }));
  }),

  /** Port from member/profile/actions.ts — getReferrerById */
  getReferrer: protectedProcedure.input(z.object({ referrerUserId: z.string() })).query(async ({ input, ctx }) => {
    if (!input.referrerUserId) return null;

    const [profile] = await ctx.dbAdmin
      .select({ id: profiles.id, name: profiles.name })
      .from(profiles)
      .where(and(eq(profiles.id, input.referrerUserId), eq(profiles.orgId, ctx.orgId)))
      .limit(1);

    if (!profile) return null;

    return { id: profile.id, displayName: profile.name || "Unknown", fullName: profile.name };
  }),

  /** Port from member/profile/actions.ts — uploadPhoto (presigned URL flow) */
  uploadPhoto: protectedProcedure
    .input(
      z.object({
        fileName: z.string(),
        fileType: z.string(),
        fileSize: z.number(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      // Validate file type
      const ALLOWED_MIME_TYPES: Record<string, string> = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
      };

      if (!ALLOWED_MIME_TYPES[input.fileType]) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "File must be a JPEG, PNG, or WebP image",
        });
      }

      if (input.fileSize > 5 * 1024 * 1024) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "File must be less than 5MB",
        });
      }

      // Note: In the API service, photo upload uses a two-step presigned URL flow.
      // The client calls this procedure to get a presigned URL, uploads directly to S3/R2,
      // then the URL is saved. For now, return metadata for the client to handle upload.
      const fileExt = ALLOWED_MIME_TYPES[input.fileType];
      const key = `${userId}.${fileExt}`;

      // TODO: Wire up S3 presigned URL generation when storage layer is migrated
      // For now, return the expected key so the client can coordinate with the storage API
      return {
        key,
        userId,
        message: "Photo upload presigned URL generation not yet wired — storage layer pending migration",
      };
    }),

  /** Port from member/profile/actions.ts — updateCommunicationPreferences */
  updateCommunicationPreferences: protectedProcedure
    .input(z.object({ emailMarketingOptIn: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      const updateData: Record<string, unknown> = {
        emailMarketingOptIn: input.emailMarketingOptIn,
      };

      // Track opt-in/opt-out timestamps for legal compliance
      if (input.emailMarketingOptIn) {
        updateData.marketingOptInAt = new Date().toISOString();
      } else {
        updateData.marketingOptOutAt = new Date().toISOString();
      }

      await ctx.dbAdmin
        .update(profiles)
        .set(updateData)
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId)));
    }),

  /** Port from member/profile/actions.ts — updateAdminNotificationPreferences */
  updateAdminNotificationPreferences: protectedProcedure
    .input(
      z.object({
        newApplications: z.boolean().optional(),
        memberChanges: z.boolean().optional(),
        paymentReceived: z.boolean().optional(),
        shiftUpdates: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const userId = ctx.profileId;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
      }

      // Verify user is an admin
      const [profile] = await ctx.dbAdmin
        .select({ role: profiles.role })
        .from(profiles)
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId)))
        .limit(1);

      if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
        throw new ForbiddenError("Not authorized");
      }

      await ctx.dbAdmin
        .update(profiles)
        .set({ adminNotificationPrefs: input })
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, ctx.orgId)));
    }),
};
