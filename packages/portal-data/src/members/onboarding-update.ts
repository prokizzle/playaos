import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { campYears } from "@playa-os/db/schema/camp-years";
import { transportMode } from "@playa-os/db/schema/enums";
import { profiles } from "@playa-os/db/schema/profiles";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { ATTENDANCE_RESPONSES } from "../contracts/attendance";
import { normalizeDietaryRestrictions } from "../contracts/dietary-restrictions";
import { upsertCampYear } from "../queries/camp-years";
import {
  lockAnnualYearRow,
  lockOrgKeyShare,
  type MainEventYearPatch,
  syncMainEventParticipation,
} from "./main-event-sync";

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
  })
  .strict()
  .refine((value) => Object.keys(value).some((key) => key !== "year"), { message: "At least one field is required" });

export type MemberOnboardingUpdate = z.infer<typeof memberOnboardingUpdateSchema>;

/** Member-owned fields only; profile and yearly state commit together. */
export async function updateMemberOnboarding(input: {
  orgId: string;
  profileId: string;
  payload: MemberOnboardingUpdate;
}) {
  const parsed = memberOnboardingUpdateSchema.safeParse(input.payload);
  if (!parsed.success) return { ok: false as const, code: "validation" as const, error: parsed.error.message };
  const { year, transportMode: transport, attendanceResponse, shelterWizardDone, ...profileFields } = parsed.data;
  const yearFields = {
    ...(transport !== undefined ? { transportMode: transport } : {}),
    ...(attendanceResponse !== undefined ? { attendanceResponse } : {}),
    ...(shelterWizardDone !== undefined ? { shelterWizardDone } : {}),
  };
  // Only fields both stores share; transport and the shelter wizard are annual-only.
  const eventPatch: MainEventYearPatch = attendanceResponse !== undefined ? { attendanceResponse } : {};
  return dbAdmin.transaction(async (tx) => {
    const profile = await tx.query.profiles.findFirst({
      columns: { id: true },
      where: and(eq(profiles.id, input.profileId), eq(profiles.orgId, input.orgId)),
    });
    if (!profile) return { ok: false as const, code: "not_found" as const, error: "Member not found" };
    let resolvedYear: number | null = null;
    if (Object.keys(yearFields).length > 0) {
      const campYear = await tx.query.campYears.findFirst({
        columns: { year: true },
        where: and(
          eq(campYears.orgId, input.orgId),
          year !== undefined ? eq(campYears.year, year) : eq(campYears.status, "active"),
        ),
      });
      if (!campYear) return { ok: false as const, code: "validation" as const, error: "Camp year not found" };
      resolvedYear = campYear.year;
      // The org before the profile write: the annual insert takes it anyway (event-row-lock-order.md).
      await lockOrgKeyShare(tx, input.orgId);
    }
    if (Object.keys(profileFields).length > 0) {
      await tx
        .update(profiles)
        .set(profileFields)
        .where(and(eq(profiles.id, input.profileId), eq(profiles.orgId, input.orgId)));
    }
    if (resolvedYear !== null) {
      await writeCampYear(tx, input.orgId, input.profileId, resolvedYear, yearFields, eventPatch);
    }
    return { ok: true as const, value: { profileId: input.profileId, year: resolvedYear } };
  });
}

/**
 * Upserts the annual row and mirrors the main-event subset onto the year's main event in the same
 * transaction, reading the pre-edit row first so the sync can carry older annual values (ADR-132).
 * Every write takes the common member lock order (`lockAnnualYearRow`) first.
 */
async function writeCampYear(
  tx: Tx,
  orgId: string,
  profileId: string,
  year: number,
  yearFields: Parameters<typeof upsertCampYear>[3],
  eventPatch: MainEventYearPatch,
): Promise<void> {
  // Locked even for an annual-only edit: a first-save INSERT takes the profile's FK KEY SHARE lock
  // after its unique-key entry, so without the common lock order it can deadlock against a
  // mirroring save that holds the profile and waits on that key (Copilot #4490184006).
  const before = await lockAnnualYearRow(tx, orgId, profileId, year);
  await upsertCampYear(profileId, year, orgId, yearFields, tx);
  if (Object.keys(eventPatch).length > 0)
    await syncMainEventParticipation(tx, orgId, profileId, year, eventPatch, before, yearFields);
}
