import type { NextRequest } from "next/server";

import { and, eq } from "drizzle-orm";

import { apiError, getAuthenticatedUser } from "@/lib/api/auth";
import { getDocumensoClient } from "@/lib/documenso/client";
import { db } from "@/lib/drizzle";
import { documentSignatures } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

/**
 * GET /api/member/documents/signed-pdf?docId=123
 * Downloads a signed PDF from Documenso for the authenticated member.
 * Verifies the member actually signed this document before returning it.
 */
export async function GET(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  const docId = request.nextUrl.searchParams.get("docId");
  if (!docId) {
    return apiError("docId query parameter is required", 400);
  }

  try {
    // Verify this member has a signature record linked to this Documenso document
    const signature = await db.query.documentSignatures.findFirst({
      columns: { id: true },
      where: and(
        eq(documentSignatures.userId, user.id),
        eq(documentSignatures.documensoDocumentId, docId),
        eq(documentSignatures.orgId, user.orgId),
      ),
    });

    if (!signature) {
      return apiError("You have not signed this document", 403);
    }

    const documenso = getDocumensoClient();
    const result = await documenso.documents.download({
      documentId: Number(docId),
      version: "signed",
    });

    const pdfData = result.result;
    if (!pdfData) {
      return apiError("No signed PDF available for this document", 404);
    }

    return new Response(pdfData as ArrayBuffer, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="signed-document-${docId}.pdf"`,
      },
    });
  } catch (err) {
    logError(err, { action: "member/documents/signed-pdf" });
    return apiError("Failed to download signed PDF", 500);
  }
}
