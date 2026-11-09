import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { formatAdminTeamLabel, getAdminTeamNamesByProfile } from "@playa-os/db/queries";
import { profiles } from "@playa-os/db/schema";
import { insertProfileSchema } from "@playa-os/db/schemas";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { getCampYear, getYearsAttended, upsertCampYear } from "@playa-os/portal-data/queries/camp-years";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod/v4";

// Profile-side fields are derived from the generated schema — column presence is
// verified at compile time. Camp-year fields (arrival/departure, transport, etc.)
// are added via .extend() since they live in the member_camp_years table, not profiles.
/** Canonical `YYYY-MM-DD` only; "2026-9-30" would compare out of order against other dates. */
const isoDate = z.iso.date({ error: "Use a date in YYYY-MM-DD form" });

const updateProfileSchema = insertProfileSchema
  .pick({
    phone: true,
    birthday: true,
    bio: true,
    emergencyContact: true,
    emergencyContactName: true,
    emergencyContactRelationship: true,
    emergencyContactPhone: true,
    otherAllergies: true,
    dietaryRestrictions: true,
    hasEpipen: true,
    tshirtSize: true,
  })
  .extend({
    name: z.string().min(2, "Name must be at least 2 characters").optional(),
    arrivalDate: isoDate.optional().nullable(),
    departureDate: isoDate.optional().nullable(),
    isBuildWeek: z.boolean().optional(),
    buildArrivalDate: isoDate.optional().nullable(),
    isStrike: z.boolean().optional(),
    transportMode: z
      .enum(["personal_vehicle", "rv", "burner_bus", "rideshare", "other", "burner_air", "private_plane"])
      .optional()
      .nullable(),
    burnerBusArrivalDate: isoDate.optional().nullable(),
    burnerBusArrivalTime: z.string().optional().nullable(),
    containerService: z.string().optional().nullable(),
    containerItemCount: z.number().optional().nullable(),
    containerShippingNotes: z.string().optional().nullable(),
    wantsBikeRental: z.boolean().optional(),
    bikeTypePreference: z.enum(["ebike", "pedal"]).optional().nullable(),
    cookOrCleanPreference: z.enum(["cook", "clean", "no_preference"]).optional().nullable(),
  })
  // A pair sent together must be in order (playa-0i3qp.11.2.36). Both are canonical ISO dates by
  // now, so they compare as text. One date checked against the stored other is not covered here.
  .superRefine((data, ctx) => {
    if (data.arrivalDate && data.departureDate && data.arrivalDate > data.departureDate) {
      ctx.addIssue({
        code: "custom",
        message: "Arrival date must be on or before departure date",
        path: ["arrivalDate"],
      });
    }
  });

/**
 * GET /api/member/profile
 * Returns the full profile for the authenticated member.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const currentYear = new Date().getFullYear();
    const orgId = user.orgId;
    const [profile, campYear, yearsAttended] = await Promise.all([
      dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)),
      }),
      getCampYear(user.id, currentYear, orgId),
      getYearsAttended(user.id, orgId),
    ]);

    if (!profile) {
      return apiError("Profile not found", 404);
    }

    // admin_teams is scoped to the org's active camp year, not the server calendar year.
    const adminTeamYear = await getActiveCampYear(orgId);
    const teamNames = await getAdminTeamNamesByProfile(orgId, adminTeamYear, [profile.id]);

    // Transform to camelCase for mobile consumption
    return apiSuccess({
      id: profile.id,
      name: profile.name,
      email: profile.email,
      phone: profile.phone,
      birthday: profile.birthday,
      bio: profile.bio,
      role: profile.role,
      status: profile.status,
      profilePhotoUrl: profile.profilePhotoPath,
      referralCode: profile.referralCode,
      isAttendingThisYear: campYear !== null && campYear !== undefined,
      createdAt: profile.createdAt,
      // Emergency contact (legacy + new structured fields)
      emergencyContact: profile.emergencyContact,
      emergencyContactName: profile.emergencyContactName,
      emergencyContactRelationship: profile.emergencyContactRelationship,
      emergencyContactPhone: profile.emergencyContactPhone,
      // Attendance dates
      arrivalDate: campYear?.arrivalDate ?? null,
      departureDate: campYear?.departureDate ?? null,
      isBuildWeek: campYear?.isBuildWeek ?? null,
      buildArrivalDate: campYear?.buildArrivalDate ?? null,
      isStrike: campYear?.isStrike ?? null,
      // Transport
      transportMode: campYear?.transportMode ?? null,
      burnerBusArrivalDate: campYear?.burnerBusArrivalDate ?? null,
      burnerBusArrivalTime: campYear?.burnerBusArrivalTime ?? null,
      // Container shipping
      containerService: campYear?.containerService ?? null,
      containerItemCount: campYear?.containerItemCount ?? null,
      containerShippingNotes: campYear?.containerShippingNotes ?? null,
      // Bike rental
      wantsBikeRental: campYear?.wantsBikeRental ?? null,
      bikeTypePreference: campYear?.bikeTypePreference ?? null,
      // Food & gear
      dietaryRestrictions: profile.dietaryRestrictions,
      otherAllergies: profile.otherAllergies,
      hasEpipen: profile.hasEpipen,
      tshirtSize: profile.tshirtSize,
      cookOrCleanPreference: campYear?.cookOrCleanPreference ?? null,
      // Experience
      yearJoined: profile.yearJoined,
      yearsAttended,
      customFields: profile.customFields,
      // Admin fields
      adminTitle: formatAdminTeamLabel(teamNames.get(profile.id)),
      adminRoles: profile.adminRoles,
      shiftCapabilities: profile.shiftCapabilities,
      // Tickets
      ticketStatus: campYear?.ticketStatus ?? null,
      ticketConfirmationNumber: campYear?.ticketConfirmationNumber ?? null,
      ticketNotes: campYear?.ticketNotes ?? null,
      hasWillCallTicket: campYear?.hasWillCallTicket ?? null,
    });
  } catch (error) {
    logError(error, { action: "member/profile" });
    return apiError("Failed to fetch profile", 500);
  }
}

/**
 * PATCH /api/member/profile
 * Updates the profile for the authenticated member.
 */
export async function PATCH(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const body = await request.json();
    const validated = updateProfileSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0]?.message ?? "Validation error", 400);
    }

    const data = validated.data;
    const orgId = user.orgId;

    const profileData: Record<string, unknown> = {};
    const campYearData: Record<string, unknown> = {};

    // Profile fields (using camelCase Drizzle column names)
    if (data.phone !== undefined) profileData.phone = data.phone;
    if (data.birthday !== undefined) profileData.birthday = data.birthday;
    if (data.bio !== undefined) profileData.bio = data.bio;
    // Emergency contact (legacy + new)
    if (data.emergencyContact !== undefined) profileData.emergencyContact = data.emergencyContact;
    if (data.emergencyContactName !== undefined) profileData.emergencyContactName = data.emergencyContactName;
    if (data.emergencyContactRelationship !== undefined)
      profileData.emergencyContactRelationship = data.emergencyContactRelationship;
    if (data.emergencyContactPhone !== undefined) profileData.emergencyContactPhone = data.emergencyContactPhone;
    // Food & gear (profile-level)
    if (data.dietaryRestrictions !== undefined) profileData.dietaryRestrictions = data.dietaryRestrictions;
    if (data.otherAllergies !== undefined) profileData.otherAllergies = data.otherAllergies;
    if (data.hasEpipen !== undefined) profileData.hasEpipen = data.hasEpipen;
    if (data.tshirtSize !== undefined) profileData.tshirtSize = data.tshirtSize;

    // Camp year fields (using camelCase Drizzle column names)
    if (data.arrivalDate !== undefined) campYearData.arrivalDate = data.arrivalDate;
    if (data.departureDate !== undefined) campYearData.departureDate = data.departureDate;
    if (data.isBuildWeek !== undefined) campYearData.isBuildWeek = data.isBuildWeek;
    if (data.buildArrivalDate !== undefined) campYearData.buildArrivalDate = data.buildArrivalDate;
    if (data.isStrike !== undefined) campYearData.isStrike = data.isStrike;
    if (data.transportMode !== undefined) campYearData.transportMode = data.transportMode;
    if (data.burnerBusArrivalDate !== undefined) campYearData.burnerBusArrivalDate = data.burnerBusArrivalDate;
    if (data.burnerBusArrivalTime !== undefined) campYearData.burnerBusArrivalTime = data.burnerBusArrivalTime;
    if (data.containerService !== undefined) campYearData.containerService = data.containerService;
    if (data.containerItemCount !== undefined) campYearData.containerItemCount = data.containerItemCount;
    if (data.containerShippingNotes !== undefined) campYearData.containerShippingNotes = data.containerShippingNotes;
    if (data.wantsBikeRental !== undefined) campYearData.wantsBikeRental = data.wantsBikeRental;
    if (data.bikeTypePreference !== undefined) campYearData.bikeTypePreference = data.bikeTypePreference;
    if (data.cookOrCleanPreference !== undefined) campYearData.cookOrCleanPreference = data.cookOrCleanPreference;

    // Handle name → firstName/lastName split (name is a generated column)
    if (data.name !== undefined) {
      const nameParts = (data.name ?? "").trim().split(/\s+/);
      profileData.firstName = nameParts[0] ?? "";
      profileData.lastName = nameParts.slice(1).join(" ");
    }

    await Promise.all([
      Object.keys(profileData).length > 0
        ? dbAdmin
            .update(profiles)
            .set(profileData)
            .where(and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)))
        : Promise.resolve(),
      Object.keys(campYearData).length > 0
        ? upsertCampYear(user.id, new Date().getFullYear(), orgId, campYearData)
        : Promise.resolve(),
    ]);

    return apiSuccess({ success: true });
  } catch (error) {
    logError(error, { action: "member/profile" });
    return apiError("Failed to update profile", 500);
  }
}
