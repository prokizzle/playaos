import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents } from "@playa-os/db/schema";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { getSignedDownloadUrl, uploadFile } from "@playa-os/portal-infra/storage/client";
import { and, eq, isNotNull } from "drizzle-orm";

import { assertEventWritable } from "../org/event-writable";
import type { SignatureType, WaiverContent } from "../waivers/types";
import { documentReadableByMember } from "./member-event-access";
import { buildSignedPdf } from "./signed-pdf";
import { randomUUID } from "node:crypto";

const SIGNATURE_IMAGE_BUCKET = "signature-images";
const SIGNED_PDF_BUCKET = "signed-pdfs";
const DOCUMENT_BUCKET = "documents";
const MAX_SIGNATURE_BYTES = 2 * 1024 * 1024;
// Signature images are embedded as PNG by buildSignedPdf, so only PNG is accepted.
const DATA_URL_RE = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;

export type MemberSigningErrorCode = "not_found" | "conflict" | "validation" | "internal";

export interface SignMemberDocumentSignature {
  /** Base64 PNG/JPEG data URL of the drawn/typed signature. */
  dataUrl: string;
  type: SignatureType;
  signerName?: string;
}

/**
 * Sign a camp document for the acting member (PLA-1258). Records the signature,
 * best-effort renders a signed PDF, and returns the signature id. Ported from
 * the portal `member/documents` action so both surfaces share one flow.
 *
 * A document of an archived event throws `EventReadOnlyError` (ADR-132), never a result code, so
 * the caller answers it as its read-only refusal (403 EVENT_READ_ONLY on the API).
 */
export async function signMemberDocument(input: {
  orgId: string;
  profileId: string;
  email?: string | null;
  documentId: string;
  ipAddress?: string | null;
  signature?: SignMemberDocumentSignature;
  /** Verified org admin: exempt from the event-participation gate, like the member document page. */
  admin?: boolean;
}): Promise<
  | { ok: true; value: { id: string; signedAt: string | null; signedPdfPath: string | null } }
  | { ok: false; code: MemberSigningErrorCode; error: string }
> {
  try {
    const document = await dbAdmin.query.documents.findFirst({
      columns: { id: true, orgId: true, source: true, filePath: true, content: true, eventId: true, year: true },
      // Members may only sign published (member-visible) documents of an event they may read.
      where: and(
        eq(documents.id, input.documentId),
        eq(documents.orgId, input.orgId),
        isNotNull(documents.publishedAt),
        eq(documents.isActive, true),
        input.admin ? undefined : documentReadableByMember(input.orgId, input.profileId),
      ),
    });
    if (!document) return { ok: false, code: "not_found", error: "Document not found" };

    const existing = await dbAdmin.query.documentSignatures.findFirst({
      columns: { id: true },
      where: and(
        eq(documentSignatures.documentId, input.documentId),
        eq(documentSignatures.userId, input.profileId),
        eq(documentSignatures.orgId, input.orgId),
      ),
    });
    if (existing) return { ok: false, code: "conflict", error: "Document is already signed" };

    let signatureImagePath: string | undefined;
    if (input.signature) {
      const match = DATA_URL_RE.exec(input.signature.dataUrl ?? "");
      if (!match) {
        return { ok: false, code: "validation", error: "signature.dataUrl must be a base64 PNG data URL" };
      }
      const bytes = Buffer.from(match[1], "base64");
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_SIGNATURE_BYTES) {
        return { ok: false, code: "validation", error: "Signature image must be between 1 byte and 2 MB" };
      }
      // Unique name so concurrent sign attempts cannot overwrite each other.
      signatureImagePath = `${input.orgId}/signatures/${input.profileId}/${randomUUID()}.png`;
      await uploadFile(SIGNATURE_IMAGE_BUCKET, signatureImagePath, bytes, "image/png");
    }

    const signerName = input.signature?.signerName?.trim() || input.email || "Member";
    const signatureType = input.signature?.type ?? "checkbox";
    // ADR-132: an archived event is read-only, and a signature is a write to it. The signature takes
    // the document's event (sync_document_signature_event_id); check it FOR SHARE until commit so an
    // archive in flight waits. A legacy event-less document is not checked.
    const row = await dbAdmin.transaction(async (tx) => {
      await assertEventWritable(tx, input.orgId, document.eventId);
      const [inserted] = await tx
        .insert(documentSignatures)
        .values({
          documentId: input.documentId,
          userId: input.profileId,
          ipAddress: input.ipAddress ?? null,
          orgId: input.orgId,
          signatureImagePath: signatureImagePath ?? null,
          signatureType,
          signerName,
        })
        .returning({ id: documentSignatures.id, signedAt: documentSignatures.signedAt });
      return inserted;
    });
    if (!row) return { ok: false, code: "internal", error: "Failed to record signature" };

    // A PDF-render failure must not lose the signature row.
    let signedPdfPath: string | null = null;
    try {
      const { pdfPath } = await buildSignedPdf({
        document: {
          id: document.id,
          orgId: document.orgId,
          source: (document.source ?? "uploaded") as "generated" | "uploaded",
          filePath: document.filePath ?? null,
          content: (document.content ?? null) as WaiverContent | null,
          eventId: document.eventId,
          year: document.year,
        },
        signature: {
          id: row.id,
          signerName,
          signedAt: row.signedAt ?? new Date().toISOString(),
          ipAddress: input.ipAddress ?? null,
          signatureType,
          signatureImagePath,
        },
      });
      await dbAdmin
        .update(documentSignatures)
        .set({ signedPdfPath: pdfPath })
        .where(and(eq(documentSignatures.id, row.id), eq(documentSignatures.orgId, input.orgId)));
      // Only report the path once it is persisted.
      signedPdfPath = pdfPath;
    } catch (err) {
      logError(err, {
        action: "members/documents/sign",
        extra: { documentId: input.documentId, signatureId: row.id, orgId: input.orgId },
      });
    }

    return { ok: true, value: { id: row.id, signedAt: row.signedAt ?? null, signedPdfPath } };
  } catch (err) {
    if (err instanceof EventReadOnlyError) throw err;
    // The unique index (document_id, user_id) is the real guard against the
    // check-then-insert race; surface it as a conflict, not a 500.
    if ((err as { code?: string }).code === "23505") {
      return { ok: false, code: "conflict", error: "Document is already signed" };
    }
    logError(err, { action: "members/documents/sign", extra: { documentId: input.documentId, orgId: input.orgId } });
    return { ok: false, code: "internal", error: "Failed to sign document" };
  }
}

/**
 * Signed download URL for the member's copy of a document (PLA-1258): their
 * signed PDF if present, otherwise the source document file.
 */
export async function getMemberDocumentDownloadUrl(input: {
  orgId: string;
  profileId: string;
  documentId: string;
  /** Verified org admin: exempt from the event-participation gate, like the member document page. */
  admin?: boolean;
}): Promise<
  { ok: true; value: { url: string; signed: boolean } } | { ok: false; code: MemberSigningErrorCode; error: string }
> {
  try {
    const document = await dbAdmin.query.documents.findFirst({
      columns: { id: true, filePath: true },
      // Members may only download published (member-visible) documents of an event they may read.
      where: and(
        eq(documents.id, input.documentId),
        eq(documents.orgId, input.orgId),
        isNotNull(documents.publishedAt),
        eq(documents.isActive, true),
        input.admin ? undefined : documentReadableByMember(input.orgId, input.profileId),
      ),
    });
    if (!document) return { ok: false, code: "not_found", error: "Document not found" };

    const signature = await dbAdmin.query.documentSignatures.findFirst({
      columns: { signedPdfPath: true },
      where: and(
        eq(documentSignatures.documentId, input.documentId),
        eq(documentSignatures.userId, input.profileId),
        eq(documentSignatures.orgId, input.orgId),
      ),
    });

    const signedPdfPath = signature?.signedPdfPath ?? null;
    const path = signedPdfPath ?? document.filePath;
    if (!path) return { ok: false, code: "validation", error: "Document has no downloadable file" };

    const url = await getSignedDownloadUrl(signedPdfPath ? SIGNED_PDF_BUCKET : DOCUMENT_BUCKET, path);
    return { ok: true, value: { url, signed: Boolean(signedPdfPath) } };
  } catch (err) {
    logError(err, {
      action: "members/documents/download-url",
      extra: { documentId: input.documentId, orgId: input.orgId },
    });
    return { ok: false, code: "internal", error: "Failed to create download URL" };
  }
}
