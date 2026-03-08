import type { NextRequest } from "next/server";

import { and, asc, eq } from "drizzle-orm";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { documentSignatures, documents } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

/**
 * GET /api/member/documents
 * Returns active documents and the user's signature status for each.
 */
export async function GET(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const currentYear = new Date().getFullYear();
    const orgId = user.orgId;

    // Get active documents for the current year
    const docsList = await db.query.documents.findMany({
      where: and(eq(documents.isActive, true), eq(documents.year, currentYear), eq(documents.orgId, orgId)),
      orderBy: [asc(documents.documentType), asc(documents.name)],
    });

    if (docsList.length === 0) {
      return apiSuccess({ documents: [], unsignedCount: 0 });
    }

    // Get user's signatures for these documents
    const _docIds = docsList.map((d) => d.id);
    const signatures = await db.query.documentSignatures.findMany({
      columns: { documentId: true, signedAt: true },
      where: and(eq(documentSignatures.userId, user.id)),
    });

    const signatureMap = new Map(signatures.map((s) => [s.documentId, s]));

    let unsignedCount = 0;

    const mapped = docsList.map((doc) => {
      const userSignature = signatureMap.get(doc.id);
      const isRequired = doc.documentType === "required";
      if (isRequired && !userSignature) {
        unsignedCount++;
      }

      return {
        id: doc.id,
        title: doc.name,
        description: doc.description,
        type: doc.documentType === "required" ? "agreement" : "reference",
        status: userSignature ? "signed" : "pending",
        url: doc.filePath,
        signedAt: userSignature?.signedAt || null,
        dueDate: doc.deadline,
        isRequired,
      };
    });

    return apiSuccess({
      documents: mapped,
      unsignedCount,
    });
  } catch (error) {
    logError(error, { action: "member/documents" });
    return apiError("Failed to fetch documents", 500);
  }
}
