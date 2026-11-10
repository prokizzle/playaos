import { dbAdmin } from "@playa-os/db/client";
import { campYears, memberCampYears } from "@playa-os/db/schema/camp-years";
import { transportMode } from "@playa-os/db/schema/enums";
import { profiles } from "@playa-os/db/schema/profiles";
import { and, eq, ilike, inArray, lte, ne } from "drizzle-orm";
import { z } from "zod";

import { normalizeDietaryRestrictions } from "../contracts/dietary-restrictions";
import { notifyAdminsOfMemberChange } from "../notifications/logistics";
import { readMemberEventParticipationFields } from "../participation/member-profile-read";
import { lockEditProfiles } from "../participation/profile-edit-locks";
import { upsertCampYear } from "../queries/camp-years";
import { releaseEventShiftSeats } from "../shifts/release-event-seats";
import {
  lockAnnualYearRow,
  lockMainEventsInOrder,
  lockMemberYear,
  lockOrgKeyShare,
  type MainEventYearPatch,
  syncMainEventParticipation,
} from "./main-event-sync";

const text = (max: number) => z.string().max(max).nullable();
const date = z.string().date().nullable();
const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/)
  .nullable();
export const memberProfileFieldsSchema = z
  .object({
    firstName: z.string().trim().min(1).max(200).optional(),
    lastName: z.string().trim().max(200).optional(),
    phone: text(100).optional(),
    emergencyContact: text(1000).optional(),
    emergencyContactName: text(200).optional(),
    emergencyContactRelationship: text(200).optional(),
    emergencyContactPhone: text(100).optional(),
    birthday: date.optional(),
    playaName: text(50).optional(),
    bio: text(500).optional(),
    homeCity: text(200).optional(),
    otherAllergies: text(2000).optional(),
    dietaryRestrictions: z.array(z.string().max(200)).max(100).transform(normalizeDietaryRestrictions).optional(),
    teamInterests: z.array(z.string().max(200)).max(100).optional(),
    hasEpipen: z.boolean().optional(),
    tshirtSize: text(50).optional(),
    referredByUserId: z.string().uuid().nullable().optional(),
    socialMedia: z
      .object({
        instagram: text(1000).optional(),
        twitter: text(1000).optional(),
        tiktok: text(1000).optional(),
        facebook: text(1000).optional(),
      })
      .strict()
      .nullable()
      .optional(),
    showSocialsInDirectory: z.boolean().optional(),
    directoryNameDisplay: z.enum(["name", "playa_name", "both"]).optional(),
  })
  .strict();
export const memberTravelFieldsSchema = z
  .object({
    arrivalDate: date.optional(),
    departureDate: date.optional(),
    buildArrivalDate: date.optional(),
    burnerBusArrivalDate: date.optional(),
    burnerBusDepartureDate: date.optional(),
    burnerAirArrivalDate: date.optional(),
    burnerAirDepartureDate: date.optional(),
    privatePlaneArrivalDate: date.optional(),
    privatePlaneDepartureDate: date.optional(),
    burnerBusArrivalTime: time.optional(),
    burnerBusDepartureTime: time.optional(),
    burnerAirArrivalTime: time.optional(),
    burnerAirDepartureTime: time.optional(),
    privatePlaneArrivalTime: time.optional(),
    privatePlaneDepartureTime: time.optional(),
    arrivalTime: z.enum(["morning", "afternoon", "evening"]).nullable().optional(),
    departureTime: z.enum(["morning", "afternoon", "evening"]).nullable().optional(),
    transportMode: z.enum(transportMode.enumValues).nullable().optional(),
    departureTransportMode: z.enum(transportMode.enumValues).nullable().optional(),
    isBuildWeek: z.boolean().optional(),
    isStrike: z.boolean().optional(),
    wantsBikeRental: z.boolean().optional(),
    attendanceResponse: z.enum(["attending", "not_attending", "undecided"]).optional(),
    containerService: text(200).optional(),
    containerItemCount: z.number().int().min(0).nullable().optional(),
    containerShippingNotes: text(5000).optional(),
    bikeTypePreference: z.enum(["ebike", "pedal"]).nullable().optional(),
    cookOrCleanPreference: z.enum(["cook", "clean", "no_preference"]).nullable().optional(),
  })
  .strict();
type MemberTravelFields = z.infer<typeof memberTravelFieldsSchema>;

/** The submitted travel fields that also live on the year's main event (ADR-132, playa-0i3qp.25). */
function mainEventYearPatch(campYear: MemberTravelFields): MainEventYearPatch {
  const { attendanceResponse, arrivalDate, departureDate, wantsBikeRental, bikeTypePreference } = campYear;
  return {
    ...(attendanceResponse !== undefined && { attendanceResponse }),
    ...(arrivalDate !== undefined && { arrivalDate }),
    ...(departureDate !== undefined && { departureDate }),
    ...(wantsBikeRental !== undefined && { wantsBikeRental }),
    ...(bikeTypePreference !== undefined && { bikeTypePreference }),
  };
}
/** Travel fields admins are told about when a member edits them, with their labels. */
export const TRAVEL_CHANGE_FIELDS = [
  ["arrivalDate", "Arrival date"],
  ["arrivalTime", "Arrival time"],
  ["departureDate", "Departure date"],
  ["departureTime", "Departure time"],
  ["isBuildWeek", "Build week"],
  ["buildArrivalDate", "Build week arrival date"],
  ["isStrike", "Strike"],
  ["transportMode", "Transport mode"],
  ["departureTransportMode", "Departure transport mode"],
  ["burnerBusArrivalDate", "Burner Bus arrival date"],
  ["burnerBusArrivalTime", "Burner Bus arrival time"],
  ["burnerBusDepartureDate", "Burner Bus departure date"],
  ["burnerBusDepartureTime", "Burner Bus departure time"],
  ["burnerAirArrivalDate", "Burner Air arrival date"],
  ["burnerAirArrivalTime", "Burner Air arrival time"],
  ["burnerAirDepartureDate", "Burner Air departure date"],
  ["burnerAirDepartureTime", "Burner Air departure time"],
  ["privatePlaneArrivalDate", "Private Plane arrival date"],
  ["privatePlaneArrivalTime", "Private Plane arrival time"],
  ["privatePlaneDepartureDate", "Private Plane departure date"],
  ["privatePlaneDepartureTime", "Private Plane departure time"],
] as const;

export const memberSelfProfilePatchSchema = z
  .object({
    profile: memberProfileFieldsSchema.optional(),
    campYear: memberTravelFieldsSchema.optional(),
    year: z.number().int().optional(),
    /** The event to write (ADR-132); the route resolves it and takes the event path. */
    eventId: z.string().uuid().optional(),
    yearsAttended: z
      .array(z.number().int().min(1900).max(9999))
      .max(150)
      .refine((years) => new Set(years).size === years.length, "Attendance years must be unique")
      .refine(
        (years) => years.every((year) => year <= new Date().getUTCFullYear()),
        "Attendance history cannot include future years",
      )
      .optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.yearsAttended !== undefined ||
      Object.keys(value.profile ?? {}).length + Object.keys(value.campYear ?? {}).length > 0,
    {
      message: "At least one profile, camp-year, or attendance-history field is required",
    },
  )
  // A pair sent together must be in order (playa-0i3qp.11.2.36): this writes member_camp_years
  // directly, which has no date constraint. Both are ISO dates here, so they compare as text.
  .superRefine((value, ctx) => {
    const { arrivalDate, departureDate } = value.campYear ?? {};
    if (arrivalDate && departureDate && arrivalDate > departureDate) {
      ctx.addIssue({
        code: "custom",
        message: "Arrival date must be on or before departure date",
        path: ["campYear", "arrivalDate"],
      });
    }
  });
export type MemberSelfProfilePatch = z.infer<typeof memberSelfProfilePatchSchema>;
export const memberSelfProfileFieldsSchema = z
  .object({
    firstName: z.string().nullable(),
    lastName: z.string().trim().max(200).nullable(),
    phone: text(100).nullable(),
    emergencyContact: text(1000).nullable(),
    emergencyContactName: text(200).nullable(),
    emergencyContactRelationship: text(200).nullable(),
    emergencyContactPhone: text(100).nullable(),
    birthday: date.nullable(),
    playaName: text(50).nullable(),
    bio: text(500).nullable(),
    homeCity: text(200).nullable(),
    otherAllergies: text(2000).nullable(),
    dietaryRestrictions: z.array(z.string().max(200)).max(100).nullable(),
    teamInterests: z.array(z.string().max(200)).max(100).nullable(),
    hasEpipen: z.boolean().nullable(),
    tshirtSize: text(50).nullable(),
    referredByUserId: z.string().uuid().nullable(),
    socialMedia: z
      .object({
        instagram: text(1000).optional(),
        twitter: text(1000).optional(),
        tiktok: text(1000).optional(),
        facebook: text(1000).optional(),
      })
      .passthrough()
      .nullable(),
    showSocialsInDirectory: z.boolean().nullable(),
    directoryNameDisplay: z.enum(["name", "playa_name", "both"]).nullable(),
    id: z.string(),
    email: z.string().nullable(),
    name: z.string().nullable(),
    role: z.string().nullable(),
    status: z.string().nullable(),
    profilePhotoPath: z.string().nullable(),
    referralCode: z.string(),
    yearJoined: z.number().nullable(),
    is747Alumni: z.boolean().nullable(),
    createdAt: z.string().nullable(),
    invitedAt: z.string().nullable(),
    adminRoles: z.array(z.string()).nullable(),
    shiftCapabilities: z.array(z.string()).nullable(),
  })
  .strict();
export const memberSelfCampYearSchema = z
  .object({
    arrivalDate: date.nullable(),
    departureDate: date.nullable(),
    buildArrivalDate: date.nullable(),
    burnerBusArrivalDate: date.nullable(),
    burnerBusDepartureDate: date.nullable(),
    burnerAirArrivalDate: date.nullable(),
    burnerAirDepartureDate: date.nullable(),
    privatePlaneArrivalDate: date.nullable(),
    privatePlaneDepartureDate: date.nullable(),
    burnerBusArrivalTime: time.nullable(),
    burnerBusDepartureTime: time.nullable(),
    burnerAirArrivalTime: time.nullable(),
    burnerAirDepartureTime: time.nullable(),
    privatePlaneArrivalTime: time.nullable(),
    privatePlaneDepartureTime: time.nullable(),
    arrivalTime: z.enum(["morning", "afternoon", "evening"]).nullable(),
    departureTime: z.enum(["morning", "afternoon", "evening"]).nullable(),
    transportMode: z.enum(transportMode.enumValues).nullable(),
    departureTransportMode: z.enum(transportMode.enumValues).nullable(),
    isBuildWeek: z.boolean().nullable(),
    isStrike: z.boolean().nullable(),
    wantsBikeRental: z.boolean().nullable(),
    attendanceResponse: z.enum(["attending", "not_attending", "undecided"]).nullable(),
    containerService: text(200).nullable(),
    containerItemCount: z.number().int().min(0).nullable(),
    containerShippingNotes: text(5000).nullable(),
    bikeTypePreference: z.enum(["ebike", "pedal"]).nullable(),
    cookOrCleanPreference: z.enum(["cook", "clean", "no_preference"]).nullable(),
    year: z.number(),
    ticketStatus: z.string().nullable(),
    ticketConfirmationNumber: z.string().nullable(),
    ticketNotes: z.string().nullable(),
    hasWillCallTicket: z.boolean().nullable(),
  })
  .strict();
export const memberSelfProfileSchema = z.object({
  profile: memberSelfProfileFieldsSchema,
  campYear: memberSelfCampYearSchema.nullable(),
  yearsAttended: z.array(z.number()),
});
const profileSelection = {
  firstName: profiles.firstName,
  lastName: profiles.lastName,
  phone: profiles.phone,
  emergencyContact: profiles.emergencyContact,
  emergencyContactName: profiles.emergencyContactName,
  emergencyContactRelationship: profiles.emergencyContactRelationship,
  emergencyContactPhone: profiles.emergencyContactPhone,
  birthday: profiles.birthday,
  playaName: profiles.playaName,
  bio: profiles.bio,
  homeCity: profiles.homeCity,
  otherAllergies: profiles.otherAllergies,
  dietaryRestrictions: profiles.dietaryRestrictions,
  teamInterests: profiles.teamInterests,
  hasEpipen: profiles.hasEpipen,
  tshirtSize: profiles.tshirtSize,
  referredByUserId: profiles.referredByUserId,
  socialMedia: profiles.socialMedia,
  showSocialsInDirectory: profiles.showSocialsInDirectory,
  directoryNameDisplay: profiles.directoryNameDisplay,
  id: profiles.id,
  email: profiles.email,
  name: profiles.name,
  role: profiles.role,
  status: profiles.status,
  profilePhotoPath: profiles.profilePhotoPath,
  referralCode: profiles.referralCode,
  yearJoined: profiles.yearJoined,
  is747Alumni: profiles.is747Alumni,
  createdAt: profiles.createdAt,
  invitedAt: profiles.invitedAt,
  adminRoles: profiles.adminRoles,
  shiftCapabilities: profiles.shiftCapabilities,
};
const yearSelection = {
  arrivalDate: memberCampYears.arrivalDate,
  departureDate: memberCampYears.departureDate,
  buildArrivalDate: memberCampYears.buildArrivalDate,
  burnerBusArrivalDate: memberCampYears.burnerBusArrivalDate,
  burnerBusDepartureDate: memberCampYears.burnerBusDepartureDate,
  burnerAirArrivalDate: memberCampYears.burnerAirArrivalDate,
  burnerAirDepartureDate: memberCampYears.burnerAirDepartureDate,
  privatePlaneArrivalDate: memberCampYears.privatePlaneArrivalDate,
  privatePlaneDepartureDate: memberCampYears.privatePlaneDepartureDate,
  burnerBusArrivalTime: memberCampYears.burnerBusArrivalTime,
  burnerBusDepartureTime: memberCampYears.burnerBusDepartureTime,
  burnerAirArrivalTime: memberCampYears.burnerAirArrivalTime,
  burnerAirDepartureTime: memberCampYears.burnerAirDepartureTime,
  privatePlaneArrivalTime: memberCampYears.privatePlaneArrivalTime,
  privatePlaneDepartureTime: memberCampYears.privatePlaneDepartureTime,
  arrivalTime: memberCampYears.arrivalTime,
  departureTime: memberCampYears.departureTime,
  transportMode: memberCampYears.transportMode,
  departureTransportMode: memberCampYears.departureTransportMode,
  isBuildWeek: memberCampYears.isBuildWeek,
  isStrike: memberCampYears.isStrike,
  wantsBikeRental: memberCampYears.wantsBikeRental,
  attendanceResponse: memberCampYears.attendanceResponse,
  containerService: memberCampYears.containerService,
  containerItemCount: memberCampYears.containerItemCount,
  containerShippingNotes: memberCampYears.containerShippingNotes,
  bikeTypePreference: memberCampYears.bikeTypePreference,
  cookOrCleanPreference: memberCampYears.cookOrCleanPreference,
  year: memberCampYears.year,
  ticketStatus: memberCampYears.ticketStatus,
  ticketConfirmationNumber: memberCampYears.ticketConfirmationNumber,
  ticketNotes: memberCampYears.ticketNotes,
  hasWillCallTicket: memberCampYears.hasWillCallTicket,
};

/** The `campYear` fields a profile read returns, besides `year`. */
export const MEMBER_CAMP_YEAR_FIELDS = Object.keys(yearSelection).filter((field) => field !== "year") as Array<
  Exclude<keyof typeof yearSelection, "year">
>;

/**
 * The member's editable profile with one scope's travel state (ADR-132). With `scope.eventId` the
 * travel state is that event's participation (`null` for a non-participant), with the annual
 * values carried onto the year's main event exactly as a save would carry them. Otherwise it is
 * the annual row for `scope.year`, or for the active camp year when no year is given.
 */
export async function getMemberSelfProfile(
  orgId: string,
  profileId: string,
  scope: { year?: number; eventId?: string } = {},
) {
  const { year, eventId } = scope;
  const [profile] = await dbAdmin
    .select(profileSelection)
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
    .limit(1);
  if (!profile) return null;
  if (eventId !== undefined && year !== undefined)
    return {
      profile,
      campYear: await eventTravelState({ orgId, eventId, profileId }, year),
      yearsAttended: await attendedYears(orgId, profileId),
    };
  const active = await dbAdmin.query.campYears.findFirst({
    columns: { year: true },
    where: and(
      eq(campYears.orgId, orgId),
      year === undefined ? eq(campYears.status, "active") : eq(campYears.year, year),
    ),
  });
  const [rows, history] = await Promise.all([
    active
      ? dbAdmin
          .select(yearSelection)
          .from(memberCampYears)
          .where(
            and(
              eq(memberCampYears.orgId, orgId),
              eq(memberCampYears.userId, profileId),
              eq(memberCampYears.year, active.year),
            ),
          )
          .limit(1)
      : Promise.resolve([]),
    attendedYears(orgId, profileId),
  ]);
  return { profile, campYear: rows[0] ?? null, yearsAttended: history };
}

/** Attendance history: an annual-only surface, never per event (ADR-132). */
async function attendedYears(orgId: string, profileId: string): Promise<number[]> {
  const rows = await dbAdmin
    .select({ year: memberCampYears.year })
    .from(memberCampYears)
    .where(
      and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.userId, profileId),
        eq(memberCampYears.attendanceResponse, "attending"),
        lte(memberCampYears.year, new Date().getUTCFullYear()),
      ),
    );
  return rows.map((row) => row.year).sort((a, b) => a - b);
}

/** The event's travel state in the annual field names a profile read returns, or null. */
async function eventTravelState(ids: { orgId: string; eventId: string; profileId: string }, year: number) {
  const fields = await readMemberEventParticipationFields(ids, year);
  if (fields === null) return null;
  // A field the event does not hold, or a value the annual contract cannot carry, reads as null.
  const values: Record<string, unknown> = fields;
  const picked = Object.fromEntries(
    MEMBER_CAMP_YEAR_FIELDS.map((field) => [field, toAnnualValue(field, values[field])]),
  );
  return { year, ...picked };
}

/**
 * An event value in the annual contract. Event columns are wider than the annual ones (free-text
 * times such as "around noon"); a value the annual schema rejects reads as null, since the annual
 * contract cannot carry it.
 */
export function toAnnualValue(field: string, value: unknown): unknown {
  const schema = (memberSelfCampYearSchema.shape as Record<string, z.ZodType | undefined>)[field];
  if (!schema) return value ?? null;
  const parsed = schema.safeParse(value ?? null);
  return parsed.success ? parsed.data : null;
}

export async function updateMemberSelfProfile(orgId: string, profileId: string, input: MemberSelfProfilePatch) {
  const payload = memberSelfProfilePatchSchema.parse(input);
  let notification: Parameters<typeof notifyAdminsOfMemberChange>[0] | undefined;
  const result = await dbAdmin.transaction(async (tx) => {
    const old = await tx.query.profiles.findFirst({
      where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    });
    if (!old) return { ok: false as const, code: "not_found" as const, error: "Member not found" };
    // The org first when annual rows may be inserted: their org_id foreign key takes it anyway, and
    // taken late it closes a cycle with an organizer or admin holding the org FOR UPDATE
    // (playa-0i3qp.11.2.33, event-row-lock-order.md).
    if (payload.yearsAttended !== undefined || Object.keys(payload.campYear ?? {}).length > 0)
      await lockOrgKeyShare(tx, orgId);
    // Profile row (and any referrer the save sets, KEY SHARE, in id order) before the annual row:
    // the order every member writer takes them in (admin full edit, the event own-profile save,
    // onboarding), so two saves setting each other as referrer cannot deadlock when the main-event
    // mirror re-locks the profile. Also serializes history replacements without locking another
    // camp's profile.
    const locked = await lockEditProfiles(tx, orgId, profileId, payload.profile?.referredByUserId);
    if (!locked) return { ok: false as const, code: "not_found" as const, error: "Member not found" };
    let resolvedYear: number | null = null;
    let oldYear: Awaited<ReturnType<typeof lockAnnualYearRow>> | undefined;
    if (Object.keys(payload.campYear ?? {}).length > 0) {
      const active = await tx.query.campYears.findFirst({
        columns: { year: true },
        where: and(
          eq(campYears.orgId, orgId),
          payload.year === undefined ? eq(campYears.status, "active") : eq(campYears.year, payload.year),
        ),
      });
      if (!active) return { ok: false as const, code: "validation" as const, error: "Camp year not found" };
      resolvedYear = active.year;
    }
    if (resolvedYear !== null && payload.campYear) {
      // Locked, so the change notification and the main-event sync compare against the row the
      // upsert below overwrites.
      oldYear = await lockAnnualYearRow(tx, orgId, profileId, resolvedYear);
      const changes: string[] = [];
      for (const [key, label] of TRAVEL_CHANGE_FIELDS) {
        if (payload.campYear[key] === undefined) continue;
        const before = oldYear?.[key] || null;
        const after = payload.campYear[key] || null;
        if (String(before) !== String(after)) changes.push(`${label}: ${before || "not set"} → ${after || "not set"}`);
      }
      if (changes.length)
        notification = {
          orgId,
          memberId: profileId,
          memberName: `${payload.profile?.firstName ?? old.firstName} ${payload.profile?.lastName ?? old.lastName}`,
          changeType: "Travel Details",
          changeDetails: changes,
        };
    }
    if (payload.profile?.referredByUserId) {
      const referrer = await tx.query.profiles.findFirst({
        columns: { id: true },
        where: and(
          eq(profiles.orgId, orgId),
          eq(profiles.id, payload.profile.referredByUserId),
          ne(profiles.id, profileId),
          inArray(profiles.role, ["member", "admin", "super_admin"]),
        ),
      });
      if (!referrer) return { ok: false as const, code: "validation" as const, error: "Invalid referrer" };
    }
    // The profile write comes before every mirror: its referrer foreign key takes KEY SHARE on
    // another member's profile, which must not wait while this transaction holds shift locks.
    if (payload.profile && Object.keys(payload.profile).length)
      await tx
        .update(profiles)
        .set(payload.profile)
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
    // Seat releases run last, once every write that checks a foreign key is done (playa-0i3qp.5).
    const releaseEventIds = new Set<string>();
    const defer = { deferSeatRelease: true };
    const track = (eventId: string | null) => {
      if (eventId) releaseEventIds.add(eventId);
    };
    if (payload.yearsAttended !== undefined) {
      const historyScope = and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.userId, profileId),
        lte(memberCampYears.year, new Date().getUTCFullYear()),
      );
      // The mirror needs the member-year lock on every year it may write (participation/mirror.ts),
      // taken before the rows are read and in ascending order so two writers cannot deadlock.
      const prior = await tx.select({ year: memberCampYears.year }).from(memberCampYears).where(historyScope);
      const touched = [...new Set([...prior.map((row) => row.year), ...payload.yearsAttended])].sort((a, b) => a - b);
      for (const year of touched) await lockMemberYear(tx, { orgId, profileId, year });
      // The full pre-edit rows: the mirror carries every annual field the event lacks (transport,
      // tickets, containers, shelter wizard) back into the reconciled annual row (main-event-sync.ts).
      const existing = await tx.select().from(memberCampYears).where(historyScope).for("update");
      // Every main event this save may mirror onto, in id order, before the first mirror: mirroring
      // in year order would take them out of order against a source-event edit (playa-0i3qp.11.2.33).
      await lockMainEventsInOrder(
        tx,
        orgId,
        resolvedYear !== null && payload.campYear ? [...touched, resolvedYear] : touched,
      );
      const selected = new Set(payload.yearsAttended);
      const beforeByYear = new Map(existing.map((row) => [row.year, row]));
      // Only real history changes are written and mirrored: a year the member un-ticked (it was
      // shown as attended) or newly ticked. Rewriting other years would bump their updatedAt and
      // let a stale annual answer outrank a newer event-side answer on a later sync.
      const wasAttending = (year: number) => beforeByYear.get(year)?.attendanceResponse === "attending";
      const removed = existing
        .filter((row) => !selected.has(row.year) && row.attendanceResponse === "attending")
        .map((row) => row.year);
      if (removed.length)
        await tx
          .update(memberCampYears)
          .set({ attendanceResponse: "not_attending", updatedAt: new Date().toISOString() })
          .where(
            and(
              eq(memberCampYears.orgId, orgId),
              eq(memberCampYears.userId, profileId),
              inArray(memberCampYears.year, removed),
            ),
          );
      for (const year of removed)
        track(
          await syncMainEventParticipation(
            tx,
            orgId,
            profileId,
            year,
            { attendanceResponse: "not_attending" },
            beforeByYear.get(year),
            undefined,
            defer,
          ),
        );
      // An unchanged attended year is not rewritten either: bumping its updatedAt would make the
      // annual answer look newer than a later event-side answer.
      for (const year of payload.yearsAttended.filter((year) => !wasAttending(year))) {
        await upsertCampYear(profileId, year, orgId, { attendanceResponse: "attending" }, tx);
        track(
          await syncMainEventParticipation(
            tx,
            orgId,
            profileId,
            year,
            { attendanceResponse: "attending" },
            beforeByYear.get(year),
            undefined,
            defer,
          ),
        );
      }
    }
    if (resolvedYear !== null && payload.campYear) {
      await upsertCampYear(profileId, resolvedYear, orgId, payload.campYear, tx);
      const eventPatch = mainEventYearPatch(payload.campYear);
      // A transport-only edit has nothing to mirror onto the main event.
      if (Object.keys(eventPatch).length > 0)
        track(
          await syncMainEventParticipation(
            tx,
            orgId,
            profileId,
            resolvedYear,
            eventPatch,
            oldYear,
            payload.campYear,
            defer,
          ),
        );
    }
    for (const eventId of [...releaseEventIds].sort()) await releaseEventShiftSeats(tx, { orgId, eventId, profileId });
    return { ok: true as const, value: { profileId, year: resolvedYear } };
  });
  if (result.ok && notification) notifyAdminsOfMemberChange(notification);
  return result;
}

export async function findMemberReferrers(orgId: string, profileId: string, query: string) {
  if (query.length < 2) return [];
  return dbAdmin
    .select({ id: profiles.id, name: profiles.name })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        ne(profiles.id, profileId),
        inArray(profiles.role, ["member", "admin", "super_admin"]),
        ilike(profiles.name, `%${query}%`),
      ),
    )
    .limit(5);
}
export async function getMemberReferrer(orgId: string, id: string) {
  const [row] = await dbAdmin
    .select({ id: profiles.id, name: profiles.name })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.id, id)))
    .limit(1);
  return row ?? null;
}
