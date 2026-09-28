import type { DbSchema } from "@playa-os/db/client";
import { profiles, shelterAssignments, shelters } from "@playa-os/db/schema";
import { and, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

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
}): Promise<Result<{ id: string }>> {
  const { db, orgId, userId, shelterId } = input;
  try {
    return await db.transaction(async (tx) => {
      const [shelter] = await tx
        .select({ id: shelters.id, maxOccupants: shelters.maxOccupants })
        .from(shelters)
        .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)))
        .for("update")
        .limit(1);
      if (!shelter) return { ok: false as const, code: "not_found" as const, error: "Shelter" };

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
        .values({ shelterId, userId, isOwner: false, status: "pending", orgId })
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
}): Promise<Result<{ id: string }>> {
  const { db, orgId, ownerUserId, shelterId, inviteeUserId } = input;
  try {
    return await db.transaction(async (tx) => {
      const [shelter] = await tx
        .select({ id: shelters.id, ownerUserId: shelters.ownerUserId, maxOccupants: shelters.maxOccupants })
        .from(shelters)
        .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)))
        .for("update")
        .limit(1);
      if (!shelter) return { ok: false as const, code: "not_found" as const, error: "Shelter" };
      if (shelter.ownerUserId !== ownerUserId) {
        return { ok: false as const, code: "forbidden" as const, error: "Only the shelter owner can send invitations" };
      }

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
        .values({ shelterId, userId: inviteeUserId, isOwner: false, status: "invited", invitedBy: ownerUserId, orgId })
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
}): Promise<Result<{ id: string }>> {
  const { db, orgId, userId, assignmentId } = input;
  try {
    const assignment = await db.query.shelterAssignments.findFirst({
      where: and(
        eq(shelterAssignments.id, assignmentId),
        eq(shelterAssignments.userId, userId),
        eq(shelterAssignments.orgId, orgId),
      ),
      columns: { id: true, isOwner: true },
    });
    if (!assignment) return { ok: false, code: "not_found", error: "Assignment" };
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
}): Promise<Result<{ id: string; status: string }>> {
  const { db, orgId, userId, assignmentId, accept } = input;
  try {
    const assignment = await db.query.shelterAssignments.findFirst({
      where: and(
        eq(shelterAssignments.id, assignmentId),
        eq(shelterAssignments.userId, userId),
        eq(shelterAssignments.orgId, orgId),
      ),
      columns: { id: true, status: true },
    });
    if (!assignment) return { ok: false, code: "not_found", error: "Invitation" };
    if (assignment.status !== "invited") {
      return { ok: false, code: "conflict", error: "This is not a pending invitation" };
    }

    if (accept) {
      const updated = await db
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
