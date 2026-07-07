import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures } from "@playa-os/db/schema";
import { apiError, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { getSignedDownloadUrl } from "@playa-os/portal-infra/storage/client";
import { and, eq } from "drizzle-orm";

/**
 * GET /api/member/documents/signed-pdf?docId=<uuid>
 * Serves a signed PDF from storage for the authenticated member.
 * Verifies the member actually signed this document before returning it.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  const docId = request.nextUrl.searchParams.get("docId");
  if (!docId) {
    return apiError("docId query parameter is required", 400);
  }

  const signature = await dbAdmin.query.documentSignatures.findFirst({
    columns: { signedPdfPath: true },
    where: and(
      eq(documentSignatures.documentId, docId),
      eq(documentSignatures.userId, user.id),
      eq(documentSignatures.orgId, user.orgId),
    ),
  });

  if (!signature) {
    return apiError("You have not signed this document", 404);
  }

  if (!signature.signedPdfPath) {
    return new Response(
      JSON.stringify({
        status: "pending",
        message: "Your signed PDF is being generated. Please try again in a moment.",
      }),
      { status: 202, headers: { "Content-Type": "application/json" } },
    );
  }

  const url = await getSignedDownloadUrl("signed-pdfs", signature.signedPdfPath, 3600);
  return Response.redirect(url);
}
