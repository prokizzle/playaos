import { dbAdmin } from "@playa-os/db/client";
import { applications, eventParticipations, events, profileEditLogs } from "@playa-os/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { and, eq, inArray, sql } from "drizzle-orm";

import { writeParticipation } from "../participation/write";
import { lockApplicationProfilesForWrite } from "./profile-write-lock";

/** Statuses an organizer can move onto the event waitlist (`canDecideParticipation`). */
const WAITLISTABLE = ["pending", "legacy_unknown"] as const;

export const EVENT_WAITLIST_ANNUAL_MESSAGE = "Only an event application can be added to the event waitlist";
export const EVENT_WAITLIST_DECIDED_MESSAGE = "A decided application cannot be added to the event waitlist";

/** Application statuses still awaiting a decision: only these can wait for an event seat. */
const UNDECIDED = new Set(["pending", "invite_sent", "interview_scheduled", "interviewed", "waitlisted"]);

export interface WaitlistApplicantForEventInput {
  /** Defaults to `dbAdmin`; tests pass their own connection. */
  db?: Pick<typeof dbAdmin, "select" | "transaction">;
  orgId: string;
  applicationId: string;
  /** Profile id of the organizer, recorded in the member's edit log. */
  editorProfileId: string;
}

export interface WaitlistApplicantForEventResult {
  participationId: string;
  profileId: string;
  eventId: string;
  /** False when the applicant was already on the event waitlist: nothing was written. */
  changed: boolean;
}

/**
 * Put an event application's applicant on that event's waitlist (playa-0i3qp.11.59): the organizer's
 * answer to EVENT_FULL. The participation is created `pending` when missing, then moved to
 * `waitlisted` and logged in the member's edit history, in one transaction. The application's own
 * status is left alone, so approving it later confirms the waitlisted row when a seat is free
 * (`APPROVAL_CONFIRMS`) or refuses with EVENT_FULL again. Waitlisting takes no seat, so it checks
 * no capacity and releases no shift seats, as `decideEventParticipation` does for a waitlisting.
 *
 * An annual application has no event to wait for: ValidationError. A decided application
 * (approved, rejected, spam or draft) and a confirmed, declined or withdrawn participation cannot be
 * waitlisted: ConflictError. An archived event is
 * EventReadOnlyError.
 *
 * Lock order (context/knowledge/patterns/event-row-lock-order.md): org, the applicant's profile,
 * the application, the event FOR SHARE (`lockApplicationProfilesForWrite`); then the writer's profile
 * FOR UPDATE (an upgrade of the lock already held), member year, event (a no-op) and participation,
 * the sequence an approval takes.
 */
export async function waitlistApplicantForEvent(
  input: WaitlistApplicantForEventInput,
): Promise<WaitlistApplicantForEventResult> {
  const { db = dbAdmin, orgId, applicationId, editorProfileId } = input;
  const [application] = await db
    .select({ userId: applications.userId, eventId: applications.eventId })
    .from(applications)
    .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)))
    .limit(1);
  if (!application) throw new NotFoundError("Application");
  if (!application.eventId) throw new ValidationError(EVENT_WAITLIST_ANNUAL_MESSAGE);
  const eventId = application.eventId;

  return db.transaction(async (tx) => {
    const locked = await lockApplicationProfilesForWrite(tx, orgId, applicationId, [application.userId]);
    // The applicant and event were read unlocked above: if either changed, the wrong rows are locked.
    if (locked.userId !== application.userId || locked.eventId !== eventId) {
      throw new ConflictError("Application changed while it was being waitlisted");
    }
    const profileId = locked.userId;
    // Read under the row lock: an approved, rejected or spam application must not gain a seat request.
    const [current] = await tx
      .select({ status: applications.status })
      .from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)))
      .limit(1);
    if (!current?.status || !UNDECIDED.has(current.status)) throw new ConflictError(EVENT_WAITLIST_DECIDED_MESSAGE);

    const written = await writeParticipation(
      tx,
      { orgId, profileId, scope: { eventId } },
      {},
      { create: "pending", deferSeatRelease: true },
    );
    if (written.event.status !== "written") throw new NotFoundError("Event participation");
    const { participationId } = written.event;

    const [row] = await tx
      .select({ status: eventParticipations.status, eventName: events.name })
      .from(eventParticipations)
      .innerJoin(events, and(eq(events.id, eventParticipations.eventId), eq(events.orgId, orgId)))
      .where(and(eq(eventParticipations.orgId, orgId), eq(eventParticipations.id, participationId)))
      .limit(1);
    if (!row) throw new NotFoundError("Event participation", participationId);
    const result = { participationId, profileId, eventId };
    if (row.status === "waitlisted") return { ...result, changed: false };
    if (!(WAITLISTABLE as readonly string[]).includes(row.status)) {
      throw new ConflictError(`A ${row.status} participation cannot be waitlisted.`);
    }

    await tx
      .update(eventParticipations)
      .set({ status: "waitlisted", decidedAt: sql`now()`, updatedAt: sql`now()` })
      .where(
        and(
          eq(eventParticipations.orgId, orgId),
          eq(eventParticipations.id, participationId),
          inArray(eventParticipations.status, [...WAITLISTABLE]),
        ),
      );
    await tx.insert(profileEditLogs).values({
      orgId,
      profileId,
      editorUserId: editorProfileId,
      // Flat `{ field: { from, to } }`, the shape the member edit history renders.
      changes: { [`${row.eventName} participation`]: { from: row.status, to: "waitlisted" } },
    });
    return { ...result, changed: true };
  });
}
