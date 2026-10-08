import { dbAdmin } from "@playa-os/db/client";
import { campYears } from "@playa-os/db/schema/camp-years";
import { transportMode } from "@playa-os/db/schema/enums";
import { profiles } from "@playa-os/db/schema/profiles";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { ATTENDANCE_RESPONSES } from "../contracts/attendance";
import { upsertCampYear } from "../queries/camp-years";

export const memberOnboardingUpdateSchema = z
  .object({
    firstName: z.string().trim().min(1).max(200).optional(),
    lastName: z.string().trim().min(1).max(200).optional(),
    phone: z.string().max(100).nullable().optional(),
    emergencyContactName: z.string().max(200).nullable().optional(),
    emergencyContactPhone: z.string().max(100).nullable().optional(),
    dietaryRestrictions: z.array(z.string().max(200)).max(100).optional(),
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
    }
    if (Object.keys(profileFields).length > 0) {
      await tx
        .update(profiles)
        .set(profileFields)
        .where(and(eq(profiles.id, input.profileId), eq(profiles.orgId, input.orgId)));
    }
    if (resolvedYear !== null) await upsertCampYear(input.profileId, resolvedYear, input.orgId, yearFields, tx);
    return { ok: true as const, value: { profileId: input.profileId, year: resolvedYear } };
  });
}
