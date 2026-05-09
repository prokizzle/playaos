import type { NextRequest } from "next/server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { documentSignatures, documents } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

const signDocumentSchema = z.object({
  documentId: z.string().min(1, "documentId is required"),
});

/**
 * POST /api/member/documents/sign
 * Signs a document for the authenticated member.
 * Body: { documentId: string, signature?: string }
 */
export async function POST(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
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
    const document = await db.query.documents.findFirst({
      columns: { id: true, documentType: true, isActive: true },
      where: and(eq(documents.id, documentId), eq(documents.orgId, orgId)),
    });

    if (!document) {
      return apiError("Document not found", 404);
    }

    if (!document.isActive) {
      return apiError("Document is no longer active", 400);
    }

    // Check for existing signature (prevent duplicates)
    const existing = await db.query.documentSignatures.findFirst({
      columns: { id: true },
      where: and(eq(documentSignatures.documentId, documentId), eq(documentSignatures.userId, user.id)),
    });

    if (existing) {
      return apiError("Document already signed", 409);
    }

    // Insert signature
    await db.insert(documentSignatures).values({
      documentId,
      userId: user.id,
      ipAddress: request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip"),
      orgId,
    });

    return apiSuccess({ success: true }, 201);
  } catch (error) {
    logError(error, { action: "member/documents/sign" });
    return apiError("Failed to sign document", 500);
  }
}
