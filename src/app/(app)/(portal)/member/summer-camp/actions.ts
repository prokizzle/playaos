"use server";

import { and, count, eq } from "drizzle-orm";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { assertValidRsvpTransition, type RsvpStatus } from "@/lib/contracts";
import { db } from "@/lib/drizzle";
import { summerCampRsvps, summerCampTaskSignups, summerCampTasks } from "@/lib/drizzle/schema/schema";
import { ConflictError, NotFoundError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";

export async function submitRSVP(userId: string, eventId: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      const nightsAttending = JSON.parse(formData.get("nights_attending") as string) as string[];
      const isDayTripOnly = formData.get("is_day_trip_only") === "true";
      const dietaryRestrictions = formData.get("dietary_restrictions") as string;
      const notes = formData.get("notes") as string;

      const values = {
        userId,
        eventId,
        status: "confirmed",
        nightsAttending,
        isDayTripOnly,
        dietaryRestrictions: dietaryRestrictions || null,
        notes: notes || null,
        owesFood: true,
        updatedAt: new Date().toISOString(),
        orgId,
      };

      // Check if RSVP exists
      const existing = await db.query.summerCampRsvps.findFirst({
        where: and(
          eq(summerCampRsvps.userId, userId),
          eq(summerCampRsvps.eventId, eventId),
          eq(summerCampRsvps.orgId, orgId),
        ),
        columns: { id: true, status: true },
      });

      if (existing) {
        // Skip transition check: submitting the RSVP form is an intentional user action
        // that can go from any non-terminal state to confirmed (including re-RSVP after cancel)
        await db
          .update(summerCampRsvps)
          .set(values)
          .where(and(eq(summerCampRsvps.id, existing.id), eq(summerCampRsvps.orgId, orgId)));
      } else {
        await db.insert(summerCampRsvps).values(values);
      }

      invalidate.memberSummerCamp();
      identifyFromDb(userId);
      track(userId, EVENTS.SUMMER_CAMP_RSVP_SUBMITTED, { eventId });
    },
    { action: "submitRSVP" },
  );
}

export async function cancelRSVP(rsvpId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      // Fetch user_id before updating so we can sync contact properties
      const rsvp = await db.query.summerCampRsvps.findFirst({
        where: and(eq(summerCampRsvps.id, rsvpId), eq(summerCampRsvps.orgId, orgId)),
        columns: { userId: true, status: true },
      });

      if (!rsvp) {
        throw new NotFoundError("RSVP");
      }

      assertValidRsvpTransition(rsvp.status as RsvpStatus, "cancelled");

      await db
        .update(summerCampRsvps)
        .set({ status: "cancelled", updatedAt: new Date().toISOString() })
        .where(and(eq(summerCampRsvps.id, rsvpId), eq(summerCampRsvps.orgId, orgId)));

      invalidate.memberSummerCamp();
      identifyFromDb(rsvp.userId);
    },
    { action: "cancelRSVP" },
  );
}

export async function signUpForTask(userId: string, taskId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      // Check if task is full
      const task = await db.query.summerCampTasks.findFirst({
        where: and(eq(summerCampTasks.id, taskId), eq(summerCampTasks.orgId, orgId)),
        columns: { maxSignups: true },
      });

      if (task?.maxSignups) {
        const [{ signupCount }] = await db
          .select({ signupCount: count() })
          .from(summerCampTaskSignups)
          .where(eq(summerCampTaskSignups.taskId, taskId));
        if (signupCount >= task.maxSignups) {
          throw new ConflictError("This task is full");
        }
      }

      await db.insert(summerCampTaskSignups).values({
        taskId,
        userId,
        orgId,
      });

      invalidate.memberSummerCamp();
      track(userId, EVENTS.SUMMER_CAMP_TASK_SIGNUP, { taskId });
    },
    { action: "signUpForTask" },
  );
}

export async function cancelTaskSignup(userId: string, taskId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      await db
        .delete(summerCampTaskSignups)
        .where(
          and(
            eq(summerCampTaskSignups.userId, userId),
            eq(summerCampTaskSignups.taskId, taskId),
            eq(summerCampTaskSignups.orgId, orgId),
          ),
        );

      invalidate.memberSummerCamp();
      track(userId, EVENTS.SUMMER_CAMP_TASK_CANCELLED, { taskId });
    },
    { action: "cancelTaskSignup" },
  );
}
