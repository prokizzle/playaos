import type { DbSchema } from "@playa-os/db/client";
import { shelterAssignments, shelters } from "@playa-os/db/schema";
import { isDeadlockDetected, isSerializationFailure } from "@playa-os/portal-infra/db/errors";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { and, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import { isDraftEvent } from "./draft-visibility";
import { hasEventShelterEligibility } from "./event-eligibility";
import { lockShelterProfiles } from "./profile-lock";

type Db = PostgresJsDatabase<DbSchema>;

export type ShelterMembershipErrorCode = "conflict" | "not_found" | "forbidden" | "read_only" | "internal";
type Result<T> = { ok: true; value: T } | { ok: false; code: ShelterMembershipErrorCode; error: string };

/** The retryable-conflict copy registration uses (`withRegistrationErrors`), so both read the same. */
const LOCK_CONFLICT_MESSAGE = "This event is being changed by another request. Try again.";

/**
 * Map a thrown error to a failed Result. An archived event (ADR-132) keeps its own code so callers
 * can say "read-only". A deadlock or serialization abort is a retryable `conflict`, not an internal
 * failure: the transaction rolled back and can run again. Anything else is `internal` with the
 * writer's message.
 */
function failure(
  error: unknown,
  internalMessage: string,
): { ok: false; code: ShelterMembershipErrorCode; error: string } {
  if (error instanceof EventReadOnlyError) return { ok: false, code: "read_only", error: error.message };
  if (isDeadlockDetected(error) || isSerializationFailure(error))
    return { ok: false, code: "conflict", error: LOCK_CONFLICT_MESSAGE };
  return { ok: false, code: "internal", error: internalMessage };
}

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
 *
 * Every writer refuses an archived event's rows (ADR-132, playa-0i3qp.11.2.33), cleanup included:
 * `assertEventWritable` holds the event FOR SHARE in the write's transaction, so an archive waits
 * for a write in flight and a write started during an archive is refused.
 */

/** A member requests to join a shelter (pending owner/admin confirmation). */
export async function joinShelter(input: {
  db: Db;
  orgId: string;
  userId: string;
  shelterId: string;
  eventId?: string;
  /** `!actorSeesDrafts(...)`: a draft event's row is then not found, before any 400/403/409 (ADR-128). */
  hideDrafts: boolean;
}): Promise<Result<{ id: string }>> {
  const { db, orgId, userId, shelterId, eventId, hideDrafts } = input;
  try {
    return await db.transaction(async (tx) => {
      // Lock order (event-row-lock-order.md): the org, then the member's profile, before the shelter
      // and the event. The assignment insert takes both through its foreign keys; reached late, a
      // registration holding the profile and waiting for the event could deadlock with it.
      await lockOrgKeyShare(tx, orgId);
      if (!(await lockShelterProfiles(tx, orgId, [userId])).has(userId))
        return { ok: false as const, code: "not_found" as const, error: "Member" };
      const [shelter] = await tx
        .select({ id: shelters.id, maxOccupants: shelters.maxOccupants, eventId: shelters.eventId })
        .from(shelters)
        .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)))
        .for("update")
        .limit(1);
      if (!shelter) return { ok: false as const, code: "not_found" as const, error: "Shelter" };
      if ((eventId && shelter.eventId !== eventId) || (hideDrafts && (await isDraftEvent(tx, orgId, shelter.eventId))))
        return { ok: false as const, code: "not_found" as const, error: "Shelter" };
      await assertEventWritable(tx, orgId, shelter.eventId);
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
  } catch (error) {
    return failure(error, "Failed to join shelter");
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
  /** `!actorSeesDrafts(...)`: a draft event's row is then not found, before any 400/403/409 (ADR-128). */
  hideDrafts: boolean;
}): Promise<Result<{ id: string }>> {
  const { db, orgId, ownerUserId, shelterId, inviteeUserId, eventId, hideDrafts } = input;
  try {
    return await db.transaction(async (tx) => {
      // Lock order (event-row-lock-order.md): the org, then the owner's and invitee's profiles in id
      // order, before the shelter and the event. The assignment insert references all three.
      await lockOrgKeyShare(tx, orgId);
      const members = await lockShelterProfiles(tx, orgId, [ownerUserId, inviteeUserId]);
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
      if ((eventId && shelter.eventId !== eventId) || (hideDrafts && (await isDraftEvent(tx, orgId, shelter.eventId))))
        return { ok: false as const, code: "not_found" as const, error: "Shelter" };
      if (shelter.ownerUserId !== ownerUserId) {
        return { ok: false as const, code: "forbidden" as const, error: "Only the shelter owner can send invitations" };
      }
      await assertEventWritable(tx, orgId, shelter.eventId);
      if (
        shelter.eventId &&
        !(await hasEventShelterEligibility(tx, { orgId, eventId: shelter.eventId, profileId: inviteeUserId }))
      )
        return { ok: false as const, code: "forbidden" as const, error: "Confirmed event participation is required" };

      // The invitee must be a member of this org — the id is client-supplied.
      if (!members.has(inviteeUserId)) return { ok: false as const, code: "not_found" as const, error: "Member" };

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
  } catch (error) {
    return failure(error, "Failed to invite");
  }
}

/** A member leaves a shelter (deletes their own non-owner assignment). */
export async function leaveShelter(input: {
  db: Db;
  orgId: string;
  userId: string;
  assignmentId: string;
  eventId?: string;
  /** `!actorSeesDrafts(...)`: a draft event's row is then not found, before any 400/403/409 (ADR-128). */
  hideDrafts: boolean;
}): Promise<Result<{ id: string }>> {
  const { db, orgId, userId, assignmentId, eventId, hideDrafts } = input;
  try {
    return await db.transaction(async (tx): Promise<Result<{ id: string }>> => {
      const assignment = await tx.query.shelterAssignments.findFirst({
        where: and(
          eq(shelterAssignments.id, assignmentId),
          eq(shelterAssignments.userId, userId),
          eq(shelterAssignments.orgId, orgId),
        ),
        columns: { id: true, isOwner: true, eventId: true },
      });
      if (!assignment) return { ok: false, code: "not_found", error: "Assignment" };
      if (
        (eventId && assignment.eventId !== eventId) ||
        (hideDrafts && (await isDraftEvent(tx, orgId, assignment.eventId)))
      )
        return { ok: false, code: "not_found", error: "Assignment" };
      if (assignment.isOwner) return { ok: false, code: "conflict", error: "Owners cannot leave their shelter" };
      await assertEventWritable(tx, orgId, assignment.eventId);

      const deleted = await tx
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
    });
  } catch (error) {
    return failure(error, "Failed to leave shelter");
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
  /** `!actorSeesDrafts(...)`: a draft event's row is then not found, before any 400/403/409 (ADR-128). */
  hideDrafts: boolean;
}): Promise<Result<{ id: string; status: string }>> {
  const { db, orgId, userId, assignmentId, accept, eventId, hideDrafts } = input;
  try {
    return await db.transaction(async (tx): Promise<Result<{ id: string; status: string }>> => {
      const assignment = await tx.query.shelterAssignments.findFirst({
        where: and(
          eq(shelterAssignments.id, assignmentId),
          eq(shelterAssignments.userId, userId),
          eq(shelterAssignments.orgId, orgId),
        ),
        columns: { id: true, status: true, eventId: true },
      });
      if (!assignment) return { ok: false, code: "not_found", error: "Invitation" };
      if (
        (eventId && assignment.eventId !== eventId) ||
        (hideDrafts && (await isDraftEvent(tx, orgId, assignment.eventId)))
      )
        return { ok: false, code: "not_found", error: "Invitation" };
      if (assignment.status !== "invited") {
        return { ok: false, code: "conflict", error: "This is not a pending invitation" };
      }
      // Accepting and declining both write the event's rows, so both are refused once it is archived.
      await assertEventWritable(tx, orgId, assignment.eventId);

      const pending = and(
        eq(shelterAssignments.id, assignmentId),
        eq(shelterAssignments.orgId, orgId),
        eq(shelterAssignments.status, "invited"),
      );
      if (!accept) {
        const deleted = await tx.delete(shelterAssignments).where(pending).returning({ id: shelterAssignments.id });
        if (deleted.length === 0) return { ok: false, code: "not_found", error: "Invitation" };
        return { ok: true, value: { id: assignmentId, status: "declined" } };
      }

      // Recheck eligibility at acceptance: the invitee may have opted out since the owner sent the
      // invitation. Declines stay available to an ineligible invitee.
      if (
        assignment.eventId &&
        !(await hasEventShelterEligibility(tx, { orgId, eventId: assignment.eventId, profileId: userId }))
      )
        return { ok: false, code: "forbidden", error: "Confirmed event participation is required" };
      const updated = await tx
        .update(shelterAssignments)
        .set({ status: "confirmed" })
        .where(pending)
        .returning({ id: shelterAssignments.id });
      if (updated.length === 0) return { ok: false, code: "not_found", error: "Invitation" };
      return { ok: true, value: { id: assignmentId, status: "confirmed" } };
    });
  } catch (error) {
    return failure(error, "Failed to respond to invitation");
  }
}
