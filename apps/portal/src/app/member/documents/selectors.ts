import { isSignableDocumentType } from "@playa-os/portal-data/documents/document-types";
import { NEEDS_EVENT_WAIVER } from "@playa-os/portal-data/documents/event-signature";
import { groupPastResources } from "@playa-os/portal-data/documents/past-resource-groups";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";

import type { MemberDocument, PastYearGroup } from "./types";

/** Minimal shape of an active document row used for shaping. */
export interface ActiveDocumentRow {
  id: string;
  name: string;
  description: string | null;
  documentType: string;
  deadline: string | null;
  filePath: string | null;
  content?: unknown;
  requiresEsignature?: boolean | null;
  /** The document's own event; null for a legacy or reusable event-less document. */
  eventId?: string | null;
}

/** Minimal shape of a signature row used for shaping. */
export interface SignatureRow {
  /** The signature id, which the viewer and signed-PDF route open. */
  id?: string;
  documentId: string;
  signedAt: string | null;
  /** The event the signature is for; null for a legacy event-less signature. */
  eventId?: string | null;
  /** The signature's own generated PDF; null while it is being generated. */
  signedPdfPath?: string | null;
}

/**
 * The rendered event, for shaping event-less documents on an event page (playa-0i3qp.11.49). Event
 * readiness counts only a signature for the event, so a legacy signature on an event-less document
 * does not make it signed there. `hasApplication` says whether the member can sign it for the event:
 * they hold an application to it or a member-visible participation in it (playa-0i3qp.11.106).
 */
export interface EventSigningContext {
  eventId: string;
  hasApplication: boolean;
}

/** Minimal shape of a past-year resource document row. */
export interface PastDocumentRow {
  id: string;
  name: string;
  description: string | null;
  filePath: string | null;
  externalUrl?: string | null;
  content?: unknown;
  year: number;
  /** The past event the resource belongs to; null for an annual resource. */
  eventId: string | null;
  eventName: string | null;
}

/**
 * Map active document rows to DocumentList items, joining signature data by document id.
 *
 * With an event context, an event-less document is signed only by a signature for that event, as
 * event readiness reads it. An earlier signature (legacy or another event's) becomes
 * `prior_signed_at`, and the row asks for a re-sign. With no application to the event the row cannot
 * be signed there at all, so it carries NEEDS_EVENT_WAIVER instead of a sign action. Event documents
 * and the annual path match any signature on the document, as before.
 */
export function toMemberDocuments(
  rows: ActiveDocumentRow[],
  signatures: SignatureRow[],
  eventContext?: EventSigningContext,
): MemberDocument[] {
  const signaturesByDoc = new Map<string, SignatureRow[]>();
  for (const s of signatures) signaturesByDoc.set(s.documentId, [...(signaturesByDoc.get(s.documentId) ?? []), s]);
  return rows.map((d) => {
    const docSignatures = signaturesByDoc.get(d.id) ?? [];
    const scopedToEvent = !!eventContext && !d.eventId;
    const signature = scopedToEvent ? docSignatures.find((s) => s.eventId === eventContext.eventId) : docSignatures[0];
    const prior = scopedToEvent && !signature ? docSignatures[0] : undefined;
    return {
      id: d.id,
      name: d.name,
      description: d.description,
      document_type: d.documentType,
      deadline: d.deadline,
      file_path: d.filePath,
      content: (d.content ?? null) as WaiverContent | null,
      is_signed: !!signature,
      signed_at: signature?.signedAt || null,
      requires_esignature: d.requiresEsignature ?? false,
      // The selected signature's own PDF: after a re-sign the legacy row's PDF is not this event's.
      signature_id: signature?.id ?? null,
      signed_pdf_path: signature?.signedPdfPath ?? null,
      prior_signed_at: prior?.signedAt ?? null,
      sign_unavailable_reason: scopedToEvent && !signature && !eventContext.hasApplication ? NEEDS_EVENT_WAIVER : null,
    };
  });
}

/** Documents that require a signature. */
export function selectRequiredDocuments(documents: MemberDocument[]): MemberDocument[] {
  return documents.filter((d) => isSignableDocumentType(d.document_type));
}

/** Current-year resource documents. */
export function selectResourceDocuments(documents: MemberDocument[]): MemberDocument[] {
  return documents.filter((d) => d.document_type === "resource");
}

/**
 * A past resource's body as the preview renders it. A raw HTML string becomes one HTML-format
 * section, so WaiverRenderer interpolates and sanitizes it; structured content is kept as is.
 */
function pastResourceContent(doc: Pick<PastDocumentRow, "id" | "name" | "content">): WaiverContent | null {
  if (typeof doc.content !== "string") return (doc.content ?? null) as WaiverContent | null;
  if (doc.content.trim().length === 0) return null;
  return {
    title: doc.name,
    sections: [{ id: `${doc.id}-body`, heading: doc.name, body: doc.content, format: "html", required: false }],
  };
}

/** Group past-year resource document rows by year, preserving input order. */
export function groupPastDocumentsByYear(rows: PastDocumentRow[]): PastYearGroup[] {
  return groupPastResources(rows).map((group) => ({
    year: group.year,
    documents: group.documents.map((doc) => ({
      id: doc.id,
      name: doc.name,
      description: doc.description,
      file_path: doc.filePath,
      external_url: doc.externalUrl ?? null,
      content: pastResourceContent(doc),
      event_id: doc.eventId,
      event_name: doc.eventName,
    })),
  }));
}
