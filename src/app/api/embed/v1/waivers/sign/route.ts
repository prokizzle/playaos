import type { NextRequest } from "next/server";

import { buildSignedPdf } from "@playa-os/portal-data/documents/signed-pdf";
import { apiError, apiSuccess } from "@playa-os/portal-infra/api/auth";
import { authenticateEmbedSubmissionRequest } from "@playa-os/portal-infra/embed/auth";
import { embedApiHeaders } from "@playa-os/portal-infra/embed/security";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { uploadFile } from "@playa-os/portal-infra/storage/client";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import { applications, documentSignatures, documents } from "@/lib/drizzle/schema/schema";

export const dynamic = "force-dynamic";

const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

const signSchema = z.object({
  waiverId: z.string().uuid(),
  applicationId: z.string().uuid(),
  signerName: z.string().min(1, "signerName is required"),
  signatureImageData: z.string().regex(PNG_DATA_URL, "signatureImageData must be a base64 PNG data URL"),
});

function decodeDataUrl(dataUrl: string): Buffer {
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, "");
  return Buffer.from(base64, "base64");
}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && "code" in e && (e as { code?: string }).code === "23505";
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: embedApiHeaders() });
}

/**
 * POST /api/embed/v1/waivers/sign — anonymous or Bearer-authenticated applicant
 * signs the active waiver. X-Camp-Key required. Side effects: insert
 * document_signatures, upload signature PNG to signature-images/{orgId}/{id}.png,
 * generate signed PDF to signed-pdfs/{orgId}/{documentId}/{signatureId}.pdf.
 * Returns 201 with { signatureId }; never echoes signerName/applicationId.
 */
export async function POST(request: NextRequest) {
  const auth = await authenticateEmbedSubmissionRequest(request);
  if (auth.error !== null) {
    return apiError(auth.error, auth.status, embedApiHeaders());
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return apiError("Invalid JSON", 400, embedApiHeaders());
  }

  const parsed = signSchema.safeParse(raw);
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? "Invalid request body", 400, embedApiHeaders());
  }
  const { waiverId, applicationId, signerName, signatureImageData } = parsed.data;

  // Verify waiver belongs to this org + active
  const waiver = await db.query.documents.findFirst({
    columns: { id: true, orgId: true, source: true, filePath: true, content: true },
    where: and(
      eq(documents.id, waiverId),
      eq(documents.orgId, auth.orgId),
      eq(documents.documentType, "waiver"),
      eq(documents.isActive, true),
    ),
  });
  if (!waiver) {
    return apiError("Waiver not found or inactive", 404, embedApiHeaders());
  }

  // Verify application belongs to this org
  const application = await db.query.applications.findFirst({
    columns: { id: true },
    where: and(eq(applications.id, applicationId), eq(applications.orgId, auth.orgId)),
  });
  if (!application) {
    return apiError("Application not found", 404, embedApiHeaders());
  }

  const ipAddress = request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip");

  // Insert with the right anchor combo. Bearer path populates both anchors
  // (user_id + application_id) for cross-reference traceability.
  let inserted: { id: string };
  try {
    const [row] = await db
      .insert(documentSignatures)
      .values({
        documentId: waiverId,
        applicationId,
        userId: auth.profileId ?? null,
        orgId: auth.orgId,
        signerName,
        signatureType: "drawn",
        ipAddress,
      })
      .returning({ id: documentSignatures.id });
    inserted = row;
  } catch (e) {
    if (isUniqueViolation(e)) {
      return apiError("Already signed", 409, embedApiHeaders());
    }
    logError(e, { action: "embed/waivers/sign/insert" });
    return apiError("Failed to record signature", 500, embedApiHeaders());
  }

  // Upload signature PNG
  const sigBuf = decodeDataUrl(signatureImageData);
  const sigPath = `${auth.orgId}/${inserted.id}.png`;
  try {
    const { path } = await uploadFile("signature-images", sigPath, sigBuf, "image/png");
    await db.update(documentSignatures).set({ signatureImagePath: path }).where(eq(documentSignatures.id, inserted.id));
  } catch (e) {
    logError(e, { action: "embed/waivers/sign/uploadSignature", extra: { sigId: inserted.id } });
    // Continue — admin can re-stamp later from the row. Signature row stays.
  }

  // Build signed PDF
  try {
    const { pdfPath } = await buildSignedPdf({
      document: {
        id: waiver.id,
        orgId: waiver.orgId,
        source: (waiver.source ?? "generated") as "generated" | "uploaded",
        filePath: waiver.filePath ?? null,
        content: (waiver.content ?? null) as never,
      },
      signature: {
        id: inserted.id,
        signerName,
        signedAt: new Date().toISOString(),
        ipAddress,
        signatureType: "drawn",
        signatureImagePath: sigPath,
      },
    });
    await db.update(documentSignatures).set({ signedPdfPath: pdfPath }).where(eq(documentSignatures.id, inserted.id));
  } catch (e) {
    logError(e, { action: "embed/waivers/sign/buildSignedPdf", extra: { sigId: inserted.id } });
    // Row stays; PDF can be regenerated later.
  }

  return apiSuccess({ signatureId: inserted.id }, 201, embedApiHeaders());
}
