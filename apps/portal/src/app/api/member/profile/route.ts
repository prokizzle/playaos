import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { adminTeamScopeOf, formatAdminTeamLabel, getAdminTeamNamesByProfile } from "@playa-os/db/queries";
import { profiles } from "@playa-os/db/schema";
import { insertProfileSchema } from "@playa-os/db/schemas";
import {
  type MemberParticipationFields,
  readMemberEventParticipationFields,
  readMemberYearParticipationFields,
} from "@playa-os/portal-data/participation/member-profile-read";
import type { ParticipationPatch } from "@playa-os/portal-data/participation/write";
import { getYearsAttended } from "@playa-os/portal-data/queries/camp-years";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { EventReadOnlyError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod/v4";

import { getMemberApiEventScope, isRefusedForArchivedEvent } from "@/lib/member-api-scope";
import { apiEventScopeError, type RenderableEventScope, type RequestEventScope } from "@/lib/request-event-scope";
import { writeOwnProfileForScope } from "@/lib/write-own-profile";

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

/** The participation fields the profile body reads, by their annual (`member_camp_years`) names. */
type CampFields = Partial<Record<keyof MemberParticipationFields, unknown>>;

/**
 * The member's participation values for the request scope (ADR-132), never the clock year: the
 * event's participation (with the main event's annual values carried, as the web profile reads
 * them), or the configured year's annual row. Null when the member has none in that scope.
 */
function readScopeFields(
  user: { id: string; orgId: string },
  scope: RenderableEventScope,
): Promise<MemberParticipationFields | null> {
  const ids = { orgId: user.orgId, profileId: user.id };
  return scope.kind === "event"
    ? // The scope resolves with read_description, which admits a declined or cancelled member:
      // their retained row is not a participation here, as the writer would reject it too.
      readMemberEventParticipationFields({ ...ids, eventId: scope.event.id }, scope.year, { memberVisibleOnly: true })
    : readMemberYearParticipationFields({ ...ids, year: scope.year });
}

/** The camp no year or event yet: the profile alone, with no participation values. */
function isUnscopedCamp(scope: RequestEventScope): boolean {
  return scope.kind === "year_required" && scope.reason === "no_active_year";
}

/**
 * Save profile fields alone, as one statement: no participation write follows, so there is no lock
 * order to keep. drizzle refuses `.set({})`, so an empty body writes nothing.
 */
async function saveProfileOnly(
  user: { id: string; orgId: string },
  profileData: Partial<typeof profiles.$inferInsert>,
): Promise<void> {
  if (Object.keys(profileData).length === 0) return;
  await dbAdmin
    .update(profiles)
    .set(profileData)
    .where(and(eq(profiles.id, user.id), eq(profiles.orgId, user.orgId)));
}

/**
 * GET /api/member/profile
 * Returns the full profile for the authenticated member.
 *
 * Participation values come from the request scope (playa-0i3qp.11.2.24, ADR-132): `?eventId=`, else
 * the configured camp year; an ambiguous year is 409 EVENT_REQUIRED. `isAttendingThisYear` means the
 * member has a participation (event) or an annual row (annual) in that scope, and the admin title
 * reads the scope's year. A camp with no configured year, or a member not registered for the scope's
 * published event, gets the profile with no values and `isAttendingThisYear: false`.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    // `read_description`, not the default `read_member_event`: a member not registered for the
    // published event still loads their profile, with no participation values (#2441 review).
    const scope = await getMemberApiEventScope(user, "read_description");
    if (!isUnscopedCamp(scope)) {
      const scopeError = apiEventScopeError(scope);
      if (scopeError) return scopeError;
    }
    const renderable = scope.kind === "event" || scope.kind === "annual" ? scope : null;

    const orgId = user.orgId;
    const [profile, fields, yearsAttended] = await Promise.all([
      dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)),
      }),
      renderable ? readScopeFields(user, renderable) : Promise.resolve(null),
      getYearsAttended(user.id, orgId),
    ]);

    if (!profile) {
      return apiError("Profile not found", 404);
    }

    const campYear: CampFields | null = fields;
    const teamNames = renderable
      ? await getAdminTeamNamesByProfile(orgId, adminTeamScopeOf(renderable), [profile.id])
      : new Map<string, string[]>();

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

    const profileData: Partial<typeof profiles.$inferInsert> = {};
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

    // `read_description` resolves the published event without a registration check: the shared
    // writer refuses a member with no visible participation (400) and an archived event (403) in its
    // transaction. `mutate_own` refused both here, before that documented 400 (#2441 review).
    const scope = await getMemberApiEventScope(user, "read_description");
    const hasCampFields = Object.keys(campYearData).length > 0;
    // A camp with no configured year has no participation to write, and an annual save with no
    // participation fields must not create the year's row (which marks the member attending).
    if (isUnscopedCamp(scope) || (scope.kind === "annual" && !hasCampFields)) {
      if (hasCampFields) return apiError("No active camp year", 400);
      await saveProfileOnly(user, profileData);
      return apiSuccess({ success: true });
    }
    if (scope.kind !== "event" && scope.kind !== "annual") {
      // An archived event answers 403 read-only, as a write that reached assertEventWritable does.
      if (await isRefusedForArchivedEvent(user, scope)) return apiError(EventReadOnlyError.MESSAGE, 403);
      return apiEventScopeError(scope) ?? apiError("Failed to update profile", 500);
    }

    // The shared writer (also the web profile and PATCH /api/v1/members/me/profile): the profile row
    // and the scope's participation in one transaction, never member_camp_years for an event.
    await writeOwnProfileForScope(
      { orgId, profileId: user.id },
      scope,
      profileData,
      campYearData as ParticipationPatch,
    );

    return apiSuccess({ success: true });
  } catch (error) {
    if (error instanceof EventReadOnlyError) return apiError(EventReadOnlyError.MESSAGE, 403);
    if (error instanceof ValidationError) return apiError(error.message, 400);
    if (error instanceof NotFoundError) return apiError("Profile not found", 404);
    logError(error, { action: "member/profile" });
    return apiError("Failed to update profile", 500);
  }
}
