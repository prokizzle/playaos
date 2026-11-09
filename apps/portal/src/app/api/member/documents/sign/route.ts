import { type NextRequest, NextResponse } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents } from "@playa-os/db/schema";
import { buildSignedPdf } from "@playa-os/portal-data/documents/signed-pdf";
import { assertEventWritable } from "@playa-os/portal-data/org/event-writable";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

const signDocumentSchema = z.object({
  documentId: z.string().min(1, "documentId is required"),
});

/**
 * POST /api/member/documents/sign
 * Signs a document for the authenticated member.
 * Body: { documentId: string }
 *
 * After insert, generates a signed PDF via `buildSignedPdf` and stores the
 * resulting path on `signed_pdf_path`. PDF generation failures are logged
 * but do NOT roll back the signature — the row stays valid and the PDF can
 * be regenerated later (PLA-488).
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const orgId = user.orgId;
    const body = await request.json();
    const validated = signDocumentSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { documentId } = validated.data;

    // Verify the document exists and is active
    const document = await dbAdmin.query.documents.findFirst({
      columns: { id: true, documentType: true, isActive: true, eventId: true },
      where: and(eq(documents.id, documentId), eq(documents.orgId, orgId)),
    });

    if (!document) {
      return apiError("Document not found", 404);
    }

    if (!document.isActive) {
      return apiError("Document is no longer active", 400);
    }

    // Check for existing signature (prevent duplicates)
    const existing = await dbAdmin.query.documentSignatures.findFirst({
      columns: { id: true },
      where: and(eq(documentSignatures.documentId, documentId), eq(documentSignatures.userId, user.id)),
    });

    if (existing) {
      return apiError("Document already signed", 409);
    }

    const forwardedFor = request.headers.get("x-forwarded-for");
    const ipAddress = forwardedFor?.split(",")[0]?.trim() || request.headers.get("x-real-ip");

    // Insert signature (returning fields needed downstream)
    // ADR-132: an archived event is read-only, and a signature is a write to it. The signature takes
    // the document's event (sync_document_signature_event_id); check it FOR SHARE until commit so an
    // archive in flight waits. A legacy event-less document is not checked.
    const inserted = await dbAdmin.transaction(async (tx) => {
      await assertEventWritable(tx, orgId, document.eventId);
      const [row] = await tx
        .insert(documentSignatures)
        .values({
          documentId,
          userId: user.id,
          ipAddress,
          orgId,
        })
        .returning({ id: documentSignatures.id, signedAt: documentSignatures.signedAt });
      return row;
    });

    // Fetch the fields buildSignedPdf needs (the duplicate-check above only loaded id/type/isActive).
    const fullDocument = await dbAdmin.query.documents.findFirst({
      columns: { id: true, orgId: true, source: true, filePath: true, content: true, eventId: true, year: true },
      where: and(eq(documents.id, documentId), eq(documents.orgId, orgId)),
    });

    if (fullDocument) {
      try {
        const { pdfPath } = await buildSignedPdf({
          document: {
            id: fullDocument.id,
            orgId: fullDocument.orgId,
            source: (fullDocument.source ?? "uploaded") as "generated" | "uploaded",
            filePath: fullDocument.filePath ?? null,
            content: (fullDocument.content ?? null) as WaiverContent | null,
            eventId: fullDocument.eventId,
            year: fullDocument.year,
          },
          signature: {
            id: inserted.id,
            signerName: user.email ?? "Member",
            signedAt: inserted.signedAt ?? new Date().toISOString(),
            ipAddress,
            signatureType: "checkbox",
          },
        });
        await dbAdmin
          .update(documentSignatures)
          .set({ signedPdfPath: pdfPath })
          .where(eq(documentSignatures.id, inserted.id));
      } catch (pdfError) {
        // Intentional: do not roll back the signature when PDF generation fails.
        // The row is still a valid record of consent; the PDF can be regenerated
        // later via a backfill script if needed.
        logError(pdfError, {
          action: "member/documents/sign/buildSignedPdf",
          extra: { signatureId: inserted.id },
        });
      }
    }

    return apiSuccess({ success: true, signatureId: inserted.id }, 201);
  } catch (error) {
    // The portal's read-only shape (member/application route): the code survives, not just the message.
    if (error instanceof EventReadOnlyError) {
      return NextResponse.json({ error: error.message, code: "EVENT_READ_ONLY" }, { status: 403 });
    }
    logError(error, { action: "member/documents/sign" });
    return apiError("Failed to sign document", 500);
  }
}
