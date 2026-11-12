/**
 * The locks a member signature takes before it writes (ADR-132,
 * context/knowledge/patterns/event-row-lock-order.md, #2358 review).
 *
 * Order: org FOR KEY SHARE, the signer's profile FOR NO KEY UPDATE, the application the signature
 * carries, then the event FOR SHARE, then the participation a participation signature carries
 * (event SHARE before participation, as every participation writer). The insert takes the profile FOR KEY SHARE through its
 * `user_id` foreign key, and `sync_document_signature_event_id` takes the application FOR SHARE,
 * both late. An approval locks the applicant's profile, then the application, then the event, so a
 * signer that held the event first and reached the application or the profile in the insert closed
 * a cycle with it (40P01). Locked up front, the signer waits before it holds anything.
 */

import type { Tx } from "@playa-os/db";
import { eventParticipations } from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { ConflictError } from "@playa-os/portal-infra/errors/errors";
import { and, eq, inArray } from "drizzle-orm";

import { lockApplicationForEventWrite } from "../applications/event-write-lock";
import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import { lockShelterProfiles } from "../shelters/profile-lock";
import type { SigningTarget } from "./event-signature";

type WritableTarget = Exclude<SigningTarget, { kind: "needs_event_waiver" }>;

/** The first two locks: the org, then the signer's profile. Take them before any other row lock. */
export async function lockSigner(tx: Tx, orgId: string, profileId: string): Promise<void> {
  await lockOrgKeyShare(tx, orgId);
  await lockShelterProfiles(tx, orgId, [profileId]);
}

/**
 * After `lockSigner`: lock the target's application and re-check it, then hold its event FOR SHARE.
 * The target was resolved from an unlocked read, so an application that moved to another event or
 * another member in between is a `ConflictError`. An archived event throws `EventReadOnlyError`.
 */
export async function lockSigningTarget(
  tx: Tx,
  orgId: string,
  profileId: string,
  target: WritableTarget,
): Promise<void> {
  if (target.kind === "event_application") {
    const application = await lockApplicationForEventWrite(tx, orgId, target.applicationId);
    if (application?.userId !== profileId || application.eventId !== target.eventId) {
      throw new ConflictError("The application changed while the document was being signed. Try again.");
    }
  }
  await assertEventWritable(tx, orgId, target.kind === "annual" ? null : target.eventId);
  if (target.kind === "event_participation") {
    // The trigger reads the participation FOR SHARE; take it here, after the event, and re-check it:
    // it must still be this member's, for this event, and member-visible.
    const [participation] = await tx
      .select({ id: eventParticipations.id })
      .from(eventParticipations)
      .where(
        and(
          eq(eventParticipations.orgId, orgId),
          eq(eventParticipations.id, target.participationId),
          eq(eventParticipations.eventId, target.eventId),
          eq(eventParticipations.profileId, profileId),
          inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
        ),
      )
      .for("share");
    if (!participation) {
      throw new ConflictError("Your participation changed while the document was being signed. Try again.");
    }
  }
}
