"use server";

import { and, count, eq } from "drizzle-orm";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { summerCampRsvps, summerCampTaskSignups, summerCampTasks } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

export async function submitRSVP(userId: string, eventId: string, formData: FormData) {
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

  try {
    // Check if RSVP exists
    const existing = await db.query.summerCampRsvps.findFirst({
      where: and(
        eq(summerCampRsvps.userId, userId),
        eq(summerCampRsvps.eventId, eventId),
        eq(summerCampRsvps.orgId, orgId),
      ),
      columns: { id: true },
    });

    if (existing) {
      await db
        .update(summerCampRsvps)
        .set(values)
        .where(and(eq(summerCampRsvps.id, existing.id), eq(summerCampRsvps.orgId, orgId)));
    } else {
      await db.insert(summerCampRsvps).values(values);
    }
  } catch (err) {
    logError(err, { action: "submitRSVP" });
    return { error: String(err) };
  }

  invalidate.memberSummerCamp();
  identifyFromDb(userId);
  track(userId, EVENTS.SUMMER_CAMP_RSVP_SUBMITTED, { eventId });
  return { success: true };
}

export async function cancelRSVP(rsvpId: string) {
  const { orgId } = await requireOrgContext();

  // Fetch user_id before updating so we can sync contact properties
  const rsvp = await db.query.summerCampRsvps.findFirst({
    where: and(eq(summerCampRsvps.id, rsvpId), eq(summerCampRsvps.orgId, orgId)),
    columns: { userId: true },
  });

  if (!rsvp) {
    return { error: "RSVP not found" };
  }

  try {
    await db
      .update(summerCampRsvps)
      .set({ status: "cancelled", updatedAt: new Date().toISOString() })
      .where(and(eq(summerCampRsvps.id, rsvpId), eq(summerCampRsvps.orgId, orgId)));
  } catch (err) {
    logError(err, { action: "cancelRSVP" });
    return { error: String(err) };
  }

  invalidate.memberSummerCamp();
  identifyFromDb(rsvp.userId);
  return { success: true };
}

export async function signUpForTask(userId: string, taskId: string) {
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
      return { error: "This task is full" };
    }
  }

  try {
    await db.insert(summerCampTaskSignups).values({
      taskId,
      userId,
      orgId,
    });
  } catch (err) {
    logError(err, { action: "signUpForTask" });
    return { error: String(err) };
  }

  invalidate.memberSummerCamp();
  track(userId, EVENTS.SUMMER_CAMP_TASK_SIGNUP, { taskId });
  return { success: true };
}

export async function cancelTaskSignup(userId: string, taskId: string) {
  const { orgId } = await requireOrgContext();

  try {
    await db
      .delete(summerCampTaskSignups)
      .where(
        and(
          eq(summerCampTaskSignups.userId, userId),
          eq(summerCampTaskSignups.taskId, taskId),
          eq(summerCampTaskSignups.orgId, orgId),
        ),
      );
  } catch (err) {
    logError(err, { action: "cancelTaskSignup" });
    return { error: String(err) };
  }

  invalidate.memberSummerCamp();
  track(userId, EVENTS.SUMMER_CAMP_TASK_CANCELLED, { taskId });
  return { success: true };
}
