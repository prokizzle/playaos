import type { DbSchema } from "@playa-os/db/client";
import { profiles, shelterAssignments, shelters } from "@playa-os/db/schema";
import { and, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { hasEventShelterEligibility } from "./event-eligibility";

type Db = PostgresJsDatabase<DbSchema>;

export type ShelterMembershipErrorCode = "conflict" | "not_found" | "forbidden" | "internal";
type Result<T> = { ok: true; value: T } | { ok: false; code: ShelterMembershipErrorCode; error: string };

async function occupantCount(db: Db, orgId: string, shelterId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(shelterAssignments)
    .where(and(eq(shelterAssignments.shelterId, shelterId), eq(shelterAssignments.orgId, orgId)));
  return row?.count ?? 0;
}

/**
 * Member shelter social flow (PLA-1260, gap G4), extracted from the portal
 * member/shelter action so the API and the portal share one implementation.
 * Capacity checks and the insert run in one transaction with the shelter row
 * locked, so concurrent joins cannot exceed the cap.
 */

/** A member requests to join a shelter (pending owner/admin confirmation). */
export async function joinShelter(input: {
  db: Db;
  orgId: string;
  userId: string;
  shelterId: string;
  eventId?: string;
}): Promise<Result<{ id: string }>> {
  const { db, orgId, userId, shelterId, eventId } = input;
  try {
    return await db.transaction(async (tx) => {
      const [shelter] = await tx
        .select({ id: shelters.id, maxOccupants: shelters.maxOccupants, eventId: shelters.eventId })
        .from(shelters)
        .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)))
        .for("update")
        .limit(1);
      if (!shelter) return { ok: false as const, code: "not_found" as const, error: "Shelter" };
      if (eventId && shelter.eventId !== eventId)
        return { ok: false as const, code: "not_found" as const, error: "Shelter" };
      if (
        shelter.eventId &&
        !(await hasEventShelterEligibility(tx, { orgId, eventId: shelter.eventId, profileId: userId }))
      )
        return { ok: false as const, code: "forbidden" as const, error: "Confirmed event participation is required" };

      const existing = await tx.query.shelterAssignments.findFirst({
        where: and(
          eq(shelterAssignments.shelterId, shelterId),
          eq(shelterAssignments.userId, userId),
          eq(shelterAssignments.orgId, orgId),
        ),
        columns: { id: true },
      });
      if (existing) return { ok: false as const, code: "conflict" as const, error: "Already assigned to this shelter" };

      if ((await occupantCount(tx, orgId, shelterId)) >= (shelter.maxOccupants ?? 1)) {
        return { ok: false as const, code: "conflict" as const, error: "Shelter is at capacity" };
      }

      const [row] = await tx
        .insert(shelterAssignments)
        .values({ shelterId, eventId: shelter.eventId, userId, isOwner: false, status: "pending", orgId })
        .returning({ id: shelterAssignments.id });
      if (!row) return { ok: false as const, code: "internal" as const, error: "Failed to join shelter" };
      return { ok: true as const, value: { id: row.id } };
    });
  } catch {
    return { ok: false, code: "internal", error: "Failed to join shelter" };
  }
}

/** A shelter owner invites a member. */
export async function inviteToShelter(input: {
  db: Db;
  orgId: string;
  ownerUserId: string;
  shelterId: string;
  inviteeUserId: string;
  eventId?: string;
}): Promise<Result<{ id: string }>> {
  const { db, orgId, ownerUserId, shelterId, inviteeUserId, eventId } = input;
  try {
    return await db.transaction(async (tx) => {
      const [shelter] = await tx
        .select({
          id: shelters.id,
          ownerUserId: shelters.ownerUserId,
          maxOccupants: shelters.maxOccupants,
          eventId: shelters.eventId,
        })
        .from(shelters)
        .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)))
        .for("update")
        .limit(1);
      if (!shelter) return { ok: false as const, code: "not_found" as const, error: "Shelter" };
      if (eventId && shelter.eventId !== eventId)
        return { ok: false as const, code: "not_found" as const, error: "Shelter" };
      if (shelter.ownerUserId !== ownerUserId) {
        return { ok: false as const, code: "forbidden" as const, error: "Only the shelter owner can send invitations" };
      }
      if (
        shelter.eventId &&
        !(await hasEventShelterEligibility(tx, { orgId, eventId: shelter.eventId, profileId: inviteeUserId }))
      )
        return { ok: false as const, code: "forbidden" as const, error: "Confirmed event participation is required" };

      // The invitee must be a member of this org — the id is client-supplied.
      const [invitee] = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.id, inviteeUserId), eq(profiles.orgId, orgId)))
        .limit(1);
      if (!invitee) return { ok: false as const, code: "not_found" as const, error: "Member" };

      const existing = await tx.query.shelterAssignments.findFirst({
        where: and(
          eq(shelterAssignments.shelterId, shelterId),
          eq(shelterAssignments.userId, inviteeUserId),
          eq(shelterAssignments.orgId, orgId),
        ),
        columns: { id: true, status: true },
      });
      if (existing) {
        return {
          ok: false as const,
          code: "conflict" as const,
          error: existing.status === "invited" ? "Already invited" : "Already assigned to this shelter",
        };
      }

      if ((await occupantCount(tx, orgId, shelterId)) >= (shelter.maxOccupants ?? 1)) {
        return { ok: false as const, code: "conflict" as const, error: "Shelter is at capacity" };
      }

      const [row] = await tx
        .insert(shelterAssignments)
        .values({
          shelterId,
          eventId: shelter.eventId,
          userId: inviteeUserId,
          isOwner: false,
          status: "invited",
          invitedBy: ownerUserId,
          orgId,
        })
        .returning({ id: shelterAssignments.id });
      if (!row) return { ok: false as const, code: "internal" as const, error: "Failed to invite" };
      return { ok: true as const, value: { id: row.id } };
    });
  } catch {
    return { ok: false, code: "internal", error: "Failed to invite" };
  }
}

/** A member leaves a shelter (deletes their own non-owner assignment). */
export async function leaveShelter(input: {
  db: Db;
  orgId: string;
  userId: string;
  assignmentId: string;
  eventId?: string;
}): Promise<Result<{ id: string }>> {
  const { db, orgId, userId, assignmentId, eventId } = input;
  try {
    const assignment = await db.query.shelterAssignments.findFirst({
      where: and(
        eq(shelterAssignments.id, assignmentId),
        eq(shelterAssignments.userId, userId),
        eq(shelterAssignments.orgId, orgId),
      ),
      columns: { id: true, isOwner: true, eventId: true },
    });
    if (!assignment) return { ok: false, code: "not_found", error: "Assignment" };
    if (eventId && assignment.eventId !== eventId) return { ok: false, code: "not_found", error: "Assignment" };
    if (assignment.isOwner) return { ok: false, code: "conflict", error: "Owners cannot leave their shelter" };

    const deleted = await db
      .delete(shelterAssignments)
      .where(
        and(
          eq(shelterAssignments.id, assignmentId),
          eq(shelterAssignments.orgId, orgId),
          eq(shelterAssignments.userId, userId),
          eq(shelterAssignments.isOwner, false),
        ),
      )
      .returning({ id: shelterAssignments.id });
    if (deleted.length === 0) return { ok: false, code: "not_found", error: "Assignment" };
    return { ok: true, value: { id: assignmentId } };
  } catch {
    return { ok: false, code: "internal", error: "Failed to leave shelter" };
  }
}

/** A member accepts or declines a shelter invitation. */
export async function respondToInvite(input: {
  db: Db;
  orgId: string;
  userId: string;
  assignmentId: string;
  accept: boolean;
  eventId?: string;
}): Promise<Result<{ id: string; status: string }>> {
  const { db, orgId, userId, assignmentId, accept, eventId } = input;
  try {
    const assignment = await db.query.shelterAssignments.findFirst({
      where: and(
        eq(shelterAssignments.id, assignmentId),
        eq(shelterAssignments.userId, userId),
        eq(shelterAssignments.orgId, orgId),
      ),
      columns: { id: true, status: true, eventId: true },
    });
    if (!assignment) return { ok: false, code: "not_found", error: "Invitation" };
    if (eventId && assignment.eventId !== eventId) return { ok: false, code: "not_found", error: "Invitation" };
    if (assignment.status !== "invited") {
      return { ok: false, code: "conflict", error: "This is not a pending invitation" };
    }

    if (accept) {
      return await db.transaction(async (tx): Promise<Result<{ id: string; status: string }>> => {
        // Recheck eligibility at acceptance: the invitee may have opted out, or the event may have
        // been archived, since the owner sent the invitation. Declines stay available.
        if (
          assignment.eventId &&
          !(await hasEventShelterEligibility(tx, { orgId, eventId: assignment.eventId, profileId: userId }))
        )
          return { ok: false, code: "forbidden", error: "Confirmed event participation is required" };
        const updated = await tx
          .update(shelterAssignments)
          .set({ status: "confirmed" })
          .where(
            and(
              eq(shelterAssignments.id, assignmentId),
              eq(shelterAssignments.orgId, orgId),
              eq(shelterAssignments.status, "invited"),
            ),
          )
          .returning({ id: shelterAssignments.id });
        if (updated.length === 0) return { ok: false, code: "not_found", error: "Invitation" };
        return { ok: true, value: { id: assignmentId, status: "confirmed" } };
      });
    }

    const deleted = await db
      .delete(shelterAssignments)
      .where(
        and(
          eq(shelterAssignments.id, assignmentId),
          eq(shelterAssignments.orgId, orgId),
          eq(shelterAssignments.status, "invited"),
        ),
      )
      .returning({ id: shelterAssignments.id });
    if (deleted.length === 0) return { ok: false, code: "not_found", error: "Invitation" };
    return { ok: true, value: { id: assignmentId, status: "declined" } };
  } catch {
    return { ok: false, code: "internal", error: "Failed to respond to invitation" };
  }
}
