import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents } from "@playa-os/db/schema";
import { isSignableDocumentType } from "@playa-os/portal-data/documents/document-types";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq } from "drizzle-orm";

/**
 * GET /api/member/documents
 * Returns active documents and the user's signature status for each.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const orgId = user.orgId;
    const activeYear = await getActiveYear(orgId);
    const year = activeYear?.year ?? new Date().getFullYear();

    // Get active documents for the current year
    const docsList = await dbAdmin.query.documents.findMany({
      where: and(eq(documents.isActive, true), eq(documents.year, year), eq(documents.orgId, orgId)),
      orderBy: [asc(documents.documentType), asc(documents.name)],
    });

    if (docsList.length === 0) {
      return apiSuccess({ documents: [], unsignedCount: 0 });
    }

    // Get user's signatures for these documents
    const _docIds = docsList.map((d) => d.id);
    const signatures = await dbAdmin.query.documentSignatures.findMany({
      columns: { documentId: true, signedAt: true },
      where: and(eq(documentSignatures.userId, user.id)),
    });

    const signatureMap = new Map(signatures.map((s) => [s.documentId, s]));

    let unsignedCount = 0;

    const mapped = docsList.map((doc) => {
      const userSignature = signatureMap.get(doc.id);
      const isRequired = isSignableDocumentType(doc.documentType);
      if (isRequired && !userSignature) {
        unsignedCount++;
      }

      return {
        id: doc.id,
        title: doc.name,
        description: doc.description,
        type: isRequired ? "agreement" : "reference",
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
