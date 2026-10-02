"use server";

import { dbAdmin } from "@playa-os/db/client";
import { availabilityOverrides, interviewerAvailability, interviewers } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logInfo } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

interface AvailabilityInput {
  day_of_week: number;
  start_time: string;
  end_time: string;
  timezone: string;
}

interface OverrideInput {
  override_date: string;
  override_type: "block" | "available";
  start_time: string | null;
  end_time: string | null;
}

export async function updateAvailability(interviewerId: string, input: AvailabilityInput) {
  return withErrorHandling(
    async () => {
      const { userId, orgId } = await requireAdminContext();

      // Verify interviewer belongs to user
      const interviewer = await dbAdmin.query.interviewers.findFirst({
        where: and(eq(interviewers.id, interviewerId), eq(interviewers.orgId, orgId)),
        columns: { id: true, userId: true },
      });

      if (!interviewer || interviewer.userId !== userId) {
        throw new Error("Unauthorized");
      }

      const [row] = await dbAdmin
        .insert(interviewerAvailability)
        .values({
          interviewerId,
          dayOfWeek: input.day_of_week,
          startTime: input.start_time,
          endTime: input.end_time,
          timezone: input.timezone,
          orgId,
        })
        .returning();

      invalidate.settingsScheduling();
      return {
        id: row.id,
        day_of_week: row.dayOfWeek,
        start_time: row.startTime,
        end_time: row.endTime,
        timezone: row.timezone,
      };
    },
    { action: "updateAvailability" },
  );
}

export async function deleteAvailability(availabilityId: string) {
  return withErrorHandling(
    async () => {
      const { userId, orgId } = await requireAdminContext();

      // Verify ownership via join
      const availability = await dbAdmin.query.interviewerAvailability.findFirst({
        where: and(eq(interviewerAvailability.id, availabilityId), eq(interviewerAvailability.orgId, orgId)),
        columns: { id: true, interviewerId: true },
      });

      if (!availability) {
        throw new NotFoundError("Availability");
      }

      // Check interviewer ownership
      const interviewer = await dbAdmin.query.interviewers.findFirst({
        where: and(eq(interviewers.id, availability.interviewerId), eq(interviewers.orgId, orgId)),
        columns: { userId: true },
      });

      if (!interviewer || interviewer.userId !== userId) {
        throw new Error("Unauthorized");
      }

      await dbAdmin
        .delete(interviewerAvailability)
        .where(and(eq(interviewerAvailability.id, availabilityId), eq(interviewerAvailability.orgId, orgId)));

      invalidate.settingsScheduling();
    },
    { action: "deleteAvailability" },
  );
}

export async function addOverride(interviewerId: string, input: OverrideInput) {
  return withErrorHandling(
    async () => {
      const { userId, orgId } = await requireAdminContext();

      // Verify interviewer belongs to user
      const interviewer = await dbAdmin.query.interviewers.findFirst({
        where: and(eq(interviewers.id, interviewerId), eq(interviewers.orgId, orgId)),
        columns: { id: true, userId: true },
      });

      if (!interviewer || interviewer.userId !== userId) {
        throw new Error("Unauthorized");
      }

      const [row] = await dbAdmin
        .insert(availabilityOverrides)
        .values({
          interviewerId,
          overrideDate: input.override_date,
          overrideType: input.override_type,
          startTime: input.start_time,
          endTime: input.end_time,
          orgId,
        })
        .returning();

      invalidate.settingsScheduling();
      return {
        id: row.id,
        override_date: row.overrideDate,
        override_type: row.overrideType,
        start_time: row.startTime,
        end_time: row.endTime,
        reason: row.reason,
      };
    },
    { action: "addOverride" },
  );
}

export async function deleteOverride(overrideId: string) {
  return withErrorHandling(
    async () => {
      const { userId, orgId } = await requireAdminContext();

      // Verify ownership via join
      const override = await dbAdmin.query.availabilityOverrides.findFirst({
        where: and(eq(availabilityOverrides.id, overrideId), eq(availabilityOverrides.orgId, orgId)),
        columns: { id: true, interviewerId: true },
      });

      if (!override) {
        throw new NotFoundError("Override");
      }

      // Check interviewer ownership
      const interviewer = await dbAdmin.query.interviewers.findFirst({
        where: and(eq(interviewers.id, override.interviewerId), eq(interviewers.orgId, orgId)),
        columns: { userId: true },
      });

      if (!interviewer || interviewer.userId !== userId) {
        throw new Error("Unauthorized");
      }

      await dbAdmin
        .delete(availabilityOverrides)
        .where(and(eq(availabilityOverrides.id, overrideId), eq(availabilityOverrides.orgId, orgId)));

      invalidate.settingsScheduling();
    },
    { action: "deleteOverride" },
  );
}

export async function updateSchedulingType(schedulingType: "google" | "external" | "manual", externalUrl?: string) {
  return withErrorHandling(
    async () => {
      const { userId, orgId } = await requireAdminContext();

      // Validate external URL if provided
      if (schedulingType === "external" && externalUrl) {
        try {
          new URL(externalUrl);
        } catch {
          throw new Error("Invalid URL format");
        }
      }

      // Upsert interviewer record
      const [data] = await dbAdmin
        .insert(interviewers)
        .values({
          userId,
          schedulingType,
          externalSchedulingUrl: schedulingType === "external" ? (externalUrl ?? null) : null,
          isActive: true,
          orgId,
        })
        .onConflictDoUpdate({
          target: [interviewers.userId],
          set: {
            schedulingType,
            externalSchedulingUrl: schedulingType === "external" ? (externalUrl ?? null) : null,
            isActive: true,
            updatedAt: new Date().toISOString(),
          },
        })
        .returning();

      logInfo("updateSchedulingType success", { userId, extra: { schedulingType } });
      invalidate.settingsScheduling();
      return data;
    },
    { action: "updateSchedulingType" },
  );
}
