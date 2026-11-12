import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { applications, documentSignatures, eventParticipations, events } from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { and, eq, inArray, isNull, or, type SQL, sql } from "drizzle-orm";

/** Shown, with no sign action, when an event-less document cannot be signed for the rendered event. */
export const NEEDS_EVENT_WAIVER = "Your camp needs to publish a waiver for this event";

/**
 * The event a member's new signature is for (ADR-132, playa-0i3qp.11.49).
 *
 * - `event_document`: the document belongs to an event; the signature takes that event.
 * - `event_application`: an event-less (legacy or reusable) document signed on event A's page. The
 *   signature carries the member's application to A, from which sync_document_signature_event_id
 *   derives event A. Event readiness counts only signatures for the event, so this is the only way
 *   an event-less document satisfies A.
 * - `event_participation`: the same, for a member with no application to A but a member-visible
 *   participation in it (playa-0i3qp.11.106). The signature carries the participation, from which the
 *   trigger derives event A and the signer.
 * - `annual`: an event-less document on the annual path; the signature carries no event.
 * - `needs_event_waiver`: an event-less document on A's page with neither an application to A nor a
 *   member-visible participation in it. The trigger rejects an event the signature has no parent for,
 *   so no signature can count for A: the camp must publish a waiver for the event.
 */
/** The transaction a signing write runs in, so its reads share the tx's locks and snapshot. */
type Reader = Tx | typeof dbAdmin;

export type SigningTarget =
  | { kind: "event_document"; eventId: string }
  | { kind: "event_application"; eventId: string; applicationId: string }
  | { kind: "event_participation"; eventId: string; participationId: string }
  | { kind: "annual" }
  | { kind: "needs_event_waiver" };

/**
 * Resolve where a signature on a document goes. `documentEventId` is the document's own event;
 * `renderedEventId` is the event the member's page rendered, or null on the annual path. Pass the
 * caller's transaction as `db` when it holds a lock: a read on another pooled connection would wait
 * outside it (#2358 review).
 */
export async function resolveSigningTarget(
  orgId: string,
  profileId: string,
  documentEventId: string | null,
  renderedEventId: string | null,
  db: Reader = dbAdmin,
): Promise<SigningTarget> {
  if (documentEventId) return { kind: "event_document", eventId: documentEventId };
  if (!renderedEventId) return { kind: "annual" };

  const application = await db.query.applications.findFirst({
    where: and(
      eq(applications.orgId, orgId),
      eq(applications.eventId, renderedEventId),
      eq(applications.userId, profileId),
    ),
    columns: { id: true },
  });
  if (application) return { kind: "event_application", eventId: renderedEventId, applicationId: application.id };

  const [participation] = await db
    .select({ id: eventParticipations.id })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, renderedEventId),
        eq(eventParticipations.profileId, profileId),
        inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
      ),
    )
    .limit(1);
  if (!participation) return { kind: "needs_event_waiver" };
  return { kind: "event_participation", eventId: renderedEventId, participationId: participation.id };
}

/** Whether a target signs an event-less document for an event through the member's application or participation. */
export function signsForEvent(
  target: SigningTarget,
): target is Extract<SigningTarget, { kind: "event_application" | "event_participation" }> {
  return target.kind === "event_application" || target.kind === "event_participation";
}

/** The owning parent a new signature carries for its target: its application or participation. */
export function signatureOwnerColumns(target: SigningTarget): { applicationId?: string; participationId?: string } {
  if (target.kind === "event_application") return { applicationId: target.applicationId };
  if (target.kind === "event_participation") return { participationId: target.participationId };
  return {};
}

/**
 * `resolveSigningTarget` for a member signing through an API (playa-0i3qp.11.55 review). An
 * event-application or event-participation target is a write for the rendered event, but only the
 * application's or participation's ownership was checked, so a retained application could sign for a
 * draft event or one whose participation was cancelled. A non-admin must also be able to read that event as a member: it is published and
 * they have a member-visible participation in it, the rule `documentReadableByMember` applies to an
 * event document. Otherwise the target is `event_unavailable`. A verified admin is exempt, as on
 * the member document page.
 */
export async function resolveMemberSigningTarget(
  orgId: string,
  profileId: string,
  documentEventId: string | null,
  renderedEventId: string | null,
  options: { admin?: boolean; db?: Reader } = {},
): Promise<SigningTarget | { kind: "event_unavailable" }> {
  const db = options.db ?? dbAdmin;
  const target = await resolveSigningTarget(orgId, profileId, documentEventId, renderedEventId, db);
  if (!signsForEvent(target) || options.admin) return target;
  const [participation] = await db
    .select({ id: eventParticipations.id })
    .from(eventParticipations)
    .innerJoin(events, and(eq(events.id, eventParticipations.eventId), eq(events.orgId, eventParticipations.orgId)))
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, target.eventId),
        eq(eventParticipations.profileId, profileId),
        inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
        eq(events.status, "published"),
      ),
    )
    .limit(1);
  return participation ? target : { kind: "event_unavailable" };
}

/**
 * A signature that is the member's: their own, or one an anonymous embed made on their application
 * (`application_id` set, `user_id` null). The embed row is the member's signature for that
 * application's event (playa-0i3qp.11.49), so every member read counts it and a member sign does
 * not insert a second row for the same document and application
 * (`document_signatures_doc_application_uq`). The embed row's user is not rewritten.
 *
 * The subquery names `applications` with an explicit SQL alias rather than Drizzle column objects,
 * as `documentReadableByMember` does: the relational query builder
 * (`db.query.documentSignatures.findMany`) re-aliases every column object in `where` to the root
 * table, which would turn `applications.user_id` into the signature's `user_id` and make the embed
 * branch never match. Only `documentSignatures.applicationId` is a column object, and it must map
 * to the root.
 */
export function memberOwnsSignature(orgId: string, profileId: string): SQL {
  return or(
    eq(documentSignatures.userId, profileId),
    and(
      isNull(documentSignatures.userId),
      sql`exists(select 1 from ${applications} as member_app where member_app.id = ${documentSignatures.applicationId} and member_app.org_id = ${orgId} and member_app.user_id = ${profileId})`,
    ),
  ) as SQL;
}

/**
 * The member's existing signature on a document that makes a new one a duplicate. On the
 * event-application path only a signature for that event counts: a legacy event-less signature, or
 * one for another event, does not cover it, while an embed signature on the same application does.
 * Elsewhere any signature of the member's on the document counts, as the unique indexes already
 * allow only one there.
 */
export function existingSignatureWhere(
  orgId: string,
  profileId: string,
  documentId: string,
  target: Exclude<SigningTarget, { kind: "needs_event_waiver" }>,
): SQL | undefined {
  if (target.kind === "event_application") {
    return and(
      eq(documentSignatures.documentId, documentId),
      eq(documentSignatures.orgId, orgId),
      eq(documentSignatures.eventId, target.eventId),
      or(eq(documentSignatures.userId, profileId), eq(documentSignatures.applicationId, target.applicationId)),
    );
  }
  // A participation signature's signer is the participant (trigger and foreign key), so the member's
  // own signature for the event is the duplicate.
  if (target.kind === "event_participation") {
    return and(
      eq(documentSignatures.documentId, documentId),
      eq(documentSignatures.orgId, orgId),
      eq(documentSignatures.eventId, target.eventId),
      eq(documentSignatures.userId, profileId),
    );
  }
  return and(
    eq(documentSignatures.documentId, documentId),
    eq(documentSignatures.userId, profileId),
    eq(documentSignatures.orgId, orgId),
  );
}
