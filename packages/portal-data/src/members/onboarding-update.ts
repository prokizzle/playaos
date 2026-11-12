import { dbAdmin } from "@playa-os/db/client";
import { campYears } from "@playa-os/db/schema/camp-years";
import { transportMode } from "@playa-os/db/schema/enums";
import { profiles } from "@playa-os/db/schema/profiles";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { ATTENDANCE_RESPONSES } from "../contracts/attendance";
import { normalizeDietaryRestrictions } from "../contracts/dietary-restrictions";
import { lockOrgKeyShare } from "../participation/org-lock";
import { isVisibleParticipation } from "../participation/own-profile-write";
import { type ParticipationScope, writeParticipation } from "../participation/write";

export const memberOnboardingUpdateSchema = z
  .object({
    firstName: z.string().trim().min(1).max(200).optional(),
    lastName: z.string().trim().min(1).max(200).optional(),
    phone: z.string().max(100).nullable().optional(),
    emergencyContactName: z.string().max(200).nullable().optional(),
    emergencyContactPhone: z.string().max(100).nullable().optional(),
    dietaryRestrictions: z.array(z.string().max(200)).max(100).transform(normalizeDietaryRestrictions).optional(),
    tshirtSize: z.string().max(50).nullable().optional(),
    bikeRentalInterest: z.boolean().nullable().optional(),
    onboardingPasswordDone: z.literal(true).optional(),
    transportMode: z.enum(transportMode.enumValues).nullable().optional(),
    attendanceResponse: z.enum(ATTENDANCE_RESPONSES).optional(),
    shelterWizardDone: z.literal(true).optional(),
    year: z.number().int().optional(),
    eventId: z.string().uuid().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).some((key) => key !== "year" && key !== "eventId"), {
    message: "At least one field is required",
  });

export type MemberOnboardingUpdate = z.infer<typeof memberOnboardingUpdateSchema>;

/** The payload fields written to the member's participation (event or camp year), not the profile. */
const PARTICIPATION_FIELDS = ["transportMode", "attendanceResponse", "shelterWizardDone"] as const;

/**
 * Whether the payload writes participation fields, so the caller must resolve the request's event
 * scope first (playa-0i3qp.11.100): a year that has an event is written through `eventId`, never as
 * the legacy year scope.
 */
export function writesParticipation(payload: MemberOnboardingUpdate): boolean {
  return PARTICIPATION_FIELDS.some((key) => payload[key] !== undefined);
}

/**
 * Member-owned fields only; profile and participation commit together. `eventId` writes that
 * event's participation (ADR-132); without it, `year` is the annual `{ year }` scope. The caller
 * resolves the request scope first and passes `eventId` whenever the year resolves to an event
 * (`writesParticipation`), and supplies `year` (the payload's, else its configured camp year, or
 * null when none is configured): this module never defaults either. Neither scope creates a
 * participation.
 */
export async function updateMemberOnboarding(input: {
  orgId: string;
  profileId: string;
  payload: MemberOnboardingUpdate;
  year: number | null;
  eventId?: string;
}) {
  const parsed = memberOnboardingUpdateSchema.safeParse(input.payload);
  if (!parsed.success) return { ok: false as const, code: "validation" as const, error: parsed.error.message };
  const {
    year: _payloadYear,
    eventId: _payloadEventId,
    transportMode: transport,
    attendanceResponse,
    shelterWizardDone,
    ...profileFields
  } = parsed.data;
  const yearFields = {
    ...(transport !== undefined ? { transportMode: transport } : {}),
    ...(attendanceResponse !== undefined ? { attendanceResponse } : {}),
    ...(shelterWizardDone !== undefined ? { shelterWizardDone } : {}),
  };
  const outcome = dbAdmin.transaction(async (tx) => {
    const profile = await tx.query.profiles.findFirst({
      columns: { id: true },
      where: and(eq(profiles.id, input.profileId), eq(profiles.orgId, input.orgId)),
    });
    if (!profile) return { ok: false as const, code: "not_found" as const, error: "Member not found" };
    let scope: ParticipationScope | null = null;
    if (Object.keys(yearFields).length > 0) {
      if (input.eventId !== undefined) scope = { eventId: input.eventId };
      else {
        const campYear =
          input.year === null
            ? undefined
            : await tx.query.campYears.findFirst({
                columns: { year: true },
                where: and(eq(campYears.orgId, input.orgId), eq(campYears.year, input.year)),
              });
        if (!campYear) return { ok: false as const, code: "validation" as const, error: "Camp year not found" };
        scope = { year: campYear.year };
      }
      // The org before the profile write: the writer takes it anyway (event-row-lock-order.md).
      await lockOrgKeyShare(tx, input.orgId);
    }
    if (Object.keys(profileFields).length > 0) {
      await tx
        .update(profiles)
        .set(profileFields)
        .where(and(eq(profiles.id, input.profileId), eq(profiles.orgId, input.orgId)));
    }
    if (scope === null) return { ok: true as const, value: { profileId: input.profileId, year: null } };
    const result = await writeParticipation(tx, { orgId: input.orgId, profileId: input.profileId, scope }, yearFields, {
      create: false,
    });
    // A refusal must roll back the profile write above, so it throws rather than returns. A
    // participation members can't see (declined, cancelled) is refused like a missing one, as
    // writeOwnProfile does; its status is read after the write, which holds the row's lock.
    if ("eventId" in scope) {
      const registered =
        result.event.status === "written" &&
        (await isVisibleParticipation(tx, input.orgId, result.event.participationId));
      if (!registered) throw new NoEventParticipationRefusal();
    }
    return { ok: true as const, value: { profileId: input.profileId, year: result.annualYear } };
  });
  try {
    return await outcome;
  } catch (error) {
    if (!(error instanceof NoEventParticipationRefusal)) throw error;
    return { ok: false as const, code: "not_found" as const, error: "Member has no participation in this event" };
  }
}

/** Aborts the onboarding transaction when the requested event has no participation for the member. */
class NoEventParticipationRefusal extends Error {}
