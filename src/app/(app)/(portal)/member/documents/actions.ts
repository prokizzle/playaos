"use server";

import { headers } from "next/headers";

import { and, eq } from "drizzle-orm";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { buildSignedPdf } from "@/lib/documents/signed-pdf";
import { db } from "@/lib/drizzle";
import { documentSignatures, documents } from "@/lib/drizzle/schema/schema";
import { ConflictError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { logError } from "@/lib/errors/logger";
import { getSignedDownloadUrl, uploadFile } from "@/lib/storage/client";
import type { SignatureType, WaiverContent } from "@/lib/waivers/types";

interface SignatureData {
  dataUrl: string;
  type: SignatureType;
  signerName: string;
}

export async function signDocument(documentId: string, signatureData?: SignatureData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, email } = await requireOrgContext();

      // Check not already signed
      const existing = await db.query.documentSignatures.findFirst({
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
      const [signatureRow] = await db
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

      const document = await db.query.documents.findFirst({
        columns: { id: true, orgId: true, source: true, filePath: true, content: true },
        where: and(eq(documents.id, documentId), eq(documents.orgId, orgId)),
      });

      if (!document) {
        logError(new Error("Document not found for signed PDF generation"), {
          action: "signDocument/loadDocumentForSignedPdf",
          signatureId: signatureRow.id,
          documentId,
          orgId,
        });
      } else {
        try {
          const { pdfPath } = await buildSignedPdf({
            document: {
              id: document.id,
              orgId: document.orgId,
              source: (document.source ?? "uploaded") as "generated" | "uploaded",
              filePath: document.filePath ?? null,
              content: (document.content ?? null) as WaiverContent | null,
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
          await db
            .update(documentSignatures)
            .set({ signedPdfPath: pdfPath })
            .where(and(eq(documentSignatures.id, signatureRow.id), eq(documentSignatures.orgId, orgId)));
        } catch (pdfError) {
          logError(pdfError, {
            action: "signDocument/buildSignedPdf",
            signatureId: signatureRow.id,
            documentId,
            orgId,
          });
        }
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
    const url = await getSignedDownloadUrl("documents", filePath);
    return { url };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to generate download URL" };
  }
}
