import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { apiError } from "@playa-os/portal-infra/api/auth";
import { getSignedDownloadUrl } from "@playa-os/portal-infra/storage/client";
import { and, eq } from "drizzle-orm";

/**
 * GET /api/admin/documents/signed-pdf?docId=<uuid>&signatureId=<uuid>
 * Serves a signed PDF from storage for admin users.
 * Requires admin or super_admin role.
 * signatureId is required to disambiguate when multiple members have signed the same document.
 */
export async function GET(request: NextRequest) {
  let orgId: string;
  try {
    ({ orgId } = await requireAdminContext());
  } catch {
    return apiError("Admin access required", 403);
  }

  const docId = request.nextUrl.searchParams.get("docId");
  if (!docId) {
    return apiError("docId query parameter is required", 400);
  }

  const signatureId = request.nextUrl.searchParams.get("signatureId");
  if (!signatureId) {
    return apiError("signatureId query parameter is required", 400);
  }

  const signature = await dbAdmin.query.documentSignatures.findFirst({
    columns: { signedPdfPath: true },
    where: and(
      eq(documentSignatures.id, signatureId),
      eq(documentSignatures.documentId, docId),
      eq(documentSignatures.orgId, orgId),
    ),
  });

  if (!signature) {
    return apiError("Signature not found for this document", 404);
  }

  if (!signature.signedPdfPath) {
    return new Response(
      JSON.stringify({ status: "pending", message: "Signed PDF is being generated. Please try again in a moment." }),
      { status: 202, headers: { "Content-Type": "application/json" } },
    );
  }

  const url = await getSignedDownloadUrl("signed-pdfs", signature.signedPdfPath, 3600);
  return Response.redirect(url);
}
