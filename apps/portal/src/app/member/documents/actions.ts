"use server";

import { headers } from "next/headers";

import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, identifyFromDb, track } from "@playa-os/portal-data/analytics";
import { sourceDocumentDownloadUrl } from "@playa-os/portal-data/documents/admin";
import { documentReadableByMember } from "@playa-os/portal-data/documents/member-event-access";
import { buildSignedPdf } from "@playa-os/portal-data/documents/signed-pdf";
import { assertEventWritable } from "@playa-os/portal-data/org/event-writable";
import type { SignatureType, WaiverContent } from "@playa-os/portal-data/waivers/types";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { uploadFile } from "@playa-os/portal-infra/storage/client";
import { isAdminRole } from "@playa-os/shared";
import { and, eq, isNotNull } from "drizzle-orm";

interface SignatureData {
  dataUrl: string;
  type: SignatureType;
  signerName: string;
}

export async function signDocument(documentId: string, signatureData?: SignatureData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, email, role } = await requireOrgContext();

      const document = await dbAdmin.query.documents.findFirst({
        columns: { id: true, orgId: true, source: true, filePath: true, content: true, eventId: true, year: true },
        // A member signs only an event document of a published event they take part in (ADR-132).
        where: and(
          eq(documents.id, documentId),
          eq(documents.orgId, orgId),
          eq(documents.isActive, true),
          isNotNull(documents.publishedAt),
          isAdminRole(role) ? undefined : documentReadableByMember(orgId, profileId),
        ),
      });
      if (!document) throw new NotFoundError("Document");

      // Check not already signed
      const existing = await dbAdmin.query.documentSignatures.findFirst({
        where: and(
          eq(documentSignatures.documentId, documentId),
          eq(documentSignatures.userId, profileId),
          eq(documentSignatures.orgId, orgId),
        ),
        columns: { id: true },
      });

      if (existing) throw new ConflictError("Already signed");

      // Get IP address for audit
      const headersList = await headers();
      const ip = headersList.get("x-forwarded-for")?.split(",")[0] || "unknown";

      // Upload signature PNG to storage for buildSignedPdf.
      let signatureImagePath: string | undefined;
      if (signatureData?.dataUrl) {
        const base64Data = signatureData.dataUrl.replace(/^data:image\/\w+;base64,/, "");
        const signatureBuffer = Buffer.from(base64Data, "base64");
        signatureImagePath = `${orgId}/signatures/${profileId}/${documentId}.png`;
        await uploadFile("signature-images", signatureImagePath, signatureBuffer, "image/png");
      }

      // Insert signature row first; PDF generation failures below do not roll it back.
      // ADR-132: an archived event is read-only, and a signature is a write to it. The signature takes
      // the document's event (sync_document_signature_event_id); check it FOR SHARE until commit so an
      // archive in flight waits. A legacy event-less document is not checked.
      const signatureRow = await dbAdmin.transaction(async (tx) => {
        await assertEventWritable(tx, orgId, document.eventId);
        const [inserted] = await tx
          .insert(documentSignatures)
          .values({
            documentId,
            userId: profileId,
            ipAddress: ip,
            orgId,
            signatureImagePath,
            signatureType: signatureData?.type ?? "checkbox",
            signerName: signatureData?.signerName ?? email ?? "Member",
          })
          .returning({ id: documentSignatures.id, signedAt: documentSignatures.signedAt });
        return inserted;
      });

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
            id: signatureRow.id,
            signerName: signatureData?.signerName ?? email ?? "Member",
            signedAt: signatureRow.signedAt ?? new Date().toISOString(),
            ipAddress: ip,
            signatureType: signatureData?.type ?? "checkbox",
            signatureImagePath,
          },
        });
        await dbAdmin
          .update(documentSignatures)
          .set({ signedPdfPath: pdfPath })
          .where(and(eq(documentSignatures.id, signatureRow.id), eq(documentSignatures.orgId, orgId)));
      } catch (pdfError) {
        logError(pdfError, {
          action: "signDocument/buildSignedPdf",
          extra: { signatureId: signatureRow.id, documentId, orgId },
        });
      }

      invalidate.memberDocuments();
      identifyFromDb(profileId);
      track(profileId, EVENTS.DOCUMENT_SIGNED, { documentId });
    },
    { action: "signDocument" },
  );
}

export async function getDocumentDownloadUrl(filePath: string) {
  try {
    const { orgId, profileId } = await requireOrgContext();
    return await sourceDocumentDownloadUrl({ orgId, filePath, admin: false, profileId });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to generate download URL" };
  }
}
