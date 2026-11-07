/**
 * "May this row still be written?" for admin Server Actions that load a row by id (ADR-132:
 * archived events are read-only). These writers never pass through a rendered-scope helper, so the
 * refusal comes from the row's own `event_id`, loaded org-scoped, then `assertEventWritable`.
 *
 * Every check here is a PRE-CHECK: none of these actions writes inside a transaction, so the event's
 * FOR SHARE lock ends with the lookup statement. An archive that commits between the check and the
 * write is not caught. A missing row (or another org's) resolves to no event and passes, so the
 * action's own not-found handling is unchanged. An annual row (`event_id` null) always passes.
 */

import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents, givebutterWidgets, meetings, scholarships, tasks } from "@playa-os/db/schema";
import { assertEventWritable } from "@playa-os/portal-data/org/event-writable";
import { and, eq, isNotNull } from "drizzle-orm";

/** Refuse a write to an archived event's task. Returns the task's event (null for annual or missing). */
export async function assertTaskWritable(orgId: string, taskId: string): Promise<string | null> {
  const [task] = await dbAdmin
    .select({ eventId: tasks.eventId })
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.orgId, orgId)))
    .limit(1);
  const eventId = task?.eventId ?? null;
  await assertEventWritable(dbAdmin, orgId, eventId);
  return eventId;
}

/** Refuse a write to an archived event's meeting. */
export async function assertMeetingWritable(orgId: string, meetingId: string): Promise<void> {
  const [meeting] = await dbAdmin
    .select({ eventId: meetings.eventId })
    .from(meetings)
    .where(and(eq(meetings.id, meetingId), eq(meetings.orgId, orgId)))
    .limit(1);
  await assertEventWritable(dbAdmin, orgId, meeting?.eventId ?? null);
}

/** Refuse a write to an archived event's document. */
export async function assertDocumentWritable(orgId: string, documentId: string): Promise<void> {
  const document = await dbAdmin.query.documents.findFirst({
    where: and(eq(documents.id, documentId), eq(documents.orgId, orgId)),
    columns: { eventId: true },
  });
  await assertEventWritable(dbAdmin, orgId, document?.eventId ?? null);
}

/**
 * Refuse a write to a signature recorded on an archived event. A signature carries its own
 * `event_id` (inherited from the application that collected it), so a reusable document (no event)
 * can hold signatures from an archived event. The signature's event wins; the document's event is the
 * fallback for signatures recorded before they carried one.
 */
export async function assertSignatureWritable(orgId: string, signatureId: string): Promise<void> {
  const [signature] = await dbAdmin
    .select({ signatureEventId: documentSignatures.eventId, documentEventId: documents.eventId })
    .from(documentSignatures)
    .innerJoin(documents, and(eq(documents.id, documentSignatures.documentId), eq(documents.orgId, orgId)))
    .where(and(eq(documentSignatures.id, signatureId), eq(documentSignatures.orgId, orgId)))
    .limit(1);
  await assertEventWritable(dbAdmin, orgId, signature?.signatureEventId ?? signature?.documentEventId ?? null);
}

/**
 * Refuse deleting a document when it, or any signature on it, belongs to an archived event. Deleting
 * the document deletes its signatures, so a reusable document must not erase an archived event's
 * signing evidence. Call it before any storage or DB delete.
 */
export async function assertDocumentDeletable(
  orgId: string,
  documentId: string,
  documentEventId: string | null,
): Promise<void> {
  await assertEventWritable(dbAdmin, orgId, documentEventId);
  const signatureEvents = await dbAdmin
    .selectDistinct({ eventId: documentSignatures.eventId })
    .from(documentSignatures)
    .where(
      and(
        eq(documentSignatures.documentId, documentId),
        eq(documentSignatures.orgId, orgId),
        isNotNull(documentSignatures.eventId),
      ),
    );
  for (const { eventId } of signatureEvents) {
    if (eventId !== documentEventId) await assertEventWritable(dbAdmin, orgId, eventId);
  }
}

/** Refuse a write to an archived event's Givebutter widget. */
export async function assertGivebutterWidgetWritable(orgId: string, widgetId: string): Promise<void> {
  const [widget] = await dbAdmin
    .select({ eventId: givebutterWidgets.eventId })
    .from(givebutterWidgets)
    .where(and(eq(givebutterWidgets.id, widgetId), eq(givebutterWidgets.orgId, orgId)))
    .limit(1);
  await assertEventWritable(dbAdmin, orgId, widget?.eventId ?? null);
}

/** Refuse a write to an archived event's scholarship. */
export async function assertScholarshipWritable(orgId: string, scholarshipId: string): Promise<void> {
  const [scholarship] = await dbAdmin
    .select({ eventId: scholarships.eventId })
    .from(scholarships)
    .where(and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)))
    .limit(1);
  await assertEventWritable(dbAdmin, orgId, scholarship?.eventId ?? null);
}
