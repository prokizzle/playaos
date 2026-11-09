import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures } from "@playa-os/db/schema";
import { memberOwnsSignature } from "@playa-os/portal-data/documents/event-signature";
import { apiError, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { getSignedDownloadUrl } from "@playa-os/portal-infra/storage/client";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

/**
 * GET /api/member/documents/signed-pdf?docId=<uuid>[&signatureId=<uuid>]
 * Serves a signed PDF from storage for the authenticated member.
 * Verifies the signature is the member's (their own, or an embed signature on their application)
 * and is on this document before returning it. `signatureId` picks one signature: a member can hold
 * a legacy signature and a re-sign for an event on one document (playa-0i3qp.11.49), and the list
 * shows the one for the rendered event. Without it the route returns one of the member's signatures.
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
  const signatureId = request.nextUrl.searchParams.get("signatureId");
  if (signatureId !== null && !z.string().uuid().safeParse(signatureId).success) {
    return apiError("signatureId must be a UUID", 400);
  }

  const signature = await dbAdmin.query.documentSignatures.findFirst({
    columns: { signedPdfPath: true },
    where: and(
      eq(documentSignatures.documentId, docId),
      memberOwnsSignature(user.orgId, user.id),
      eq(documentSignatures.orgId, user.orgId),
      signatureId ? eq(documentSignatures.id, signatureId) : undefined,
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
