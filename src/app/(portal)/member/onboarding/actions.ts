"use server";

import { clerkClient } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { assertValidAttendanceResponse } from "@/lib/contracts";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { AttendanceResponse } from "@/lib/queries/camp-years";
import { upsertCampYear } from "@/lib/queries/camp-years";

export interface RequiredProfileFields {
  first_name: string;
  last_name: string;
  phone: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  dietary_restrictions: string[];
  tshirt_size: string;
  transport_mode: string;
}

export async function updateRequiredFields(data: RequiredProfileFields) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const { orgId } = await requireOrgContext();
      const currentYear = new Date().getFullYear();

      // Profile fields and year-scoped fields are written in parallel
      await Promise.all([
        db
          .update(profiles)
          .set({
            firstName: data.first_name,
            lastName: data.last_name,
            phone: data.phone,
            emergencyContactName: data.emergency_contact_name,
            emergencyContactPhone: data.emergency_contact_phone,
            dietaryRestrictions: data.dietary_restrictions,
            tshirtSize: data.tshirt_size,
          })
          .where(and(eq(profiles.id, user.id), eq(profiles.orgId, orgId))),
        upsertCampYear(user.id, currentYear, orgId, {
          transportMode: data.transport_mode === "unsure" ? null : data.transport_mode || null,
        }),
      ]);

      invalidate.memberProfile();
    },
    { action: "updateRequiredFields" },
  );
}

export async function setAttendanceResponse(response: AttendanceResponse) {
  return withErrorHandling(
    async () => {
      assertValidAttendanceResponse(response);
      const user = await requireAuth();
      const { orgId } = await requireOrgContext();
      const currentYear = new Date().getFullYear();

      await upsertCampYear(user.id, currentYear, orgId, { attendanceResponse: response });

      invalidate.memberProfile();
    },
    { action: "setAttendanceResponse" },
  );
}

export async function setPasswordAndMarkDone(password: string) {
  return withErrorHandling(
    async () => {
      if (!password || password.length < 8) {
        throw new ValidationError("Password must be at least 8 characters.");
      }

      const user = await requireAuth();
      const { orgId, clerkUserId } = await requireOrgContext();

      const clerk = await clerkClient();
      await clerk.users.updateUser(clerkUserId, { password });

      await db
        .update(profiles)
        .set({ onboardingPasswordDone: true })
        .where(and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)));

      invalidate.memberProfile();
    },
    { action: "setPasswordAndMarkDone" },
  );
}

export async function skipPasswordGate() {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const { orgId } = await requireOrgContext();

      await db
        .update(profiles)
        .set({ onboardingPasswordDone: true })
        .where(and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)));

      invalidate.memberProfile();
    },
    { action: "skipPasswordGate" },
  );
}

export async function markShelterWizardDone() {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const { orgId } = await requireOrgContext();
      const currentYear = new Date().getFullYear();

      await upsertCampYear(user.id, currentYear, orgId, { shelterWizardDone: true });

      invalidate.memberProfile();
    },
    { action: "markShelterWizardDone" },
  );
}
