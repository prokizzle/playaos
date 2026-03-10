"use server";

import { and, eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import {
  campGamesEvents,
  campGamesMedals,
  campGamesRoles,
  campGamesTeamMembers,
  campGamesTeams,
} from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

// Team actions
export async function createTeam(formData: FormData) {
  const { orgId } = await requireAdminContext();

  const name = formData.get("name") as string;
  const color = formData.get("color") as string;
  const mascot = formData.get("mascot") as string;

  try {
    await db.insert(campGamesTeams).values({
      year: new Date().getFullYear(),
      name,
      color: color || null,
      mascot: mascot || null,
      orgId,
    });
    invalidate.adminCampEvents();
  } catch (error) {
    logError(error, { action: "createTeam" });
  }
}

export async function deleteTeam(teamId: string) {
  const { orgId } = await requireAdminContext();

  try {
    await db
      .update(campGamesTeams)
      .set({ isActive: false })
      .where(and(eq(campGamesTeams.id, teamId), eq(campGamesTeams.orgId, orgId)));
    invalidate.adminCampEvents();
  } catch (error) {
    logError(error, { action: "deleteTeam" });
  }
}

export async function addTeamMember(teamId: string, userId: string, role = "participant") {
  const { orgId } = await requireAdminContext();

  try {
    await db.insert(campGamesTeamMembers).values({
      teamId,
      userId,
      role,
      orgId,
    });
    invalidate.adminCampEvents();
  } catch (error) {
    logError(error, { action: "addTeamMember" });
  }
}

export async function removeTeamMember(memberId: string) {
  const { orgId } = await requireAdminContext();

  try {
    await db
      .delete(campGamesTeamMembers)
      .where(and(eq(campGamesTeamMembers.id, memberId), eq(campGamesTeamMembers.orgId, orgId)));
    invalidate.adminCampEvents();
  } catch (error) {
    logError(error, { action: "removeTeamMember" });
  }
}

// Event actions
export async function createEvent(formData: FormData) {
  const { orgId } = await requireAdminContext();

  const name = formData.get("name") as string;
  const description = formData.get("description") as string;
  const scoringType = formData.get("scoring_type") as string;
  const maxScore = parseInt(formData.get("max_score") as string, 10);
  const scheduledTime = formData.get("scheduled_time") as string;
  const location = formData.get("location") as string;

  try {
    await db.insert(campGamesEvents).values({
      year: new Date().getFullYear(),
      name,
      description: description || null,
      scoringType: scoringType || "points",
      maxScore: Number.isNaN(maxScore) ? null : maxScore,
      scheduledTime: scheduledTime || null,
      location: location || null,
      orgId,
    });
    invalidate.adminCampEvents();
  } catch (error) {
    logError(error, { action: "createEvent" });
  }
}

export async function deleteEvent(eventId: string) {
  const { orgId } = await requireAdminContext();

  try {
    await db
      .update(campGamesEvents)
      .set({ isActive: false })
      .where(and(eq(campGamesEvents.id, eventId), eq(campGamesEvents.orgId, orgId)));
    invalidate.adminCampEvents();
  } catch (error) {
    logError(error, { action: "deleteEvent" });
  }
}

// Medal actions
export async function updateMedals(medalType: string, formData: FormData) {
  const { orgId } = await requireAdminContext();

  const quantityOrdered = parseInt(formData.get("quantity_ordered") as string, 10);
  const notes = formData.get("notes") as string;

  try {
    await db
      .insert(campGamesMedals)
      .values({
        year: new Date().getFullYear(),
        medalType,
        quantityOrdered: Number.isNaN(quantityOrdered) ? 0 : quantityOrdered,
        notes: notes || null,
        updatedAt: new Date().toISOString(),
        orgId,
      })
      .onConflictDoUpdate({
        target: [campGamesMedals.year, campGamesMedals.medalType],
        set: {
          quantityOrdered: Number.isNaN(quantityOrdered) ? 0 : quantityOrdered,
          notes: notes || null,
          updatedAt: new Date().toISOString(),
        },
      });
    invalidate.adminCampEvents();
  } catch (error) {
    logError(error, { action: "updateMedals" });
  }
}

// Role actions
export async function assignRole(formData: FormData) {
  const { orgId } = await requireAdminContext();

  const eventId = formData.get("event_id") as string;
  const roleType = formData.get("role_type") as string;
  const userId = formData.get("user_id") as string;
  const notes = formData.get("notes") as string;

  try {
    await db.insert(campGamesRoles).values({
      eventId: eventId || null,
      roleType,
      userId: userId || null,
      notes: notes || null,
      orgId,
    });
    invalidate.adminCampEvents();
  } catch (error) {
    logError(error, { action: "assignRole" });
  }
}

export async function removeRole(roleId: string) {
  const { orgId } = await requireAdminContext();

  try {
    await db.delete(campGamesRoles).where(and(eq(campGamesRoles.id, roleId), eq(campGamesRoles.orgId, orgId)));
    invalidate.adminCampEvents();
  } catch (error) {
    logError(error, { action: "removeRole" });
  }
}
