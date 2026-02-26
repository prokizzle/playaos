import type { NextRequest } from "next/server";

import { apiError, getAuthenticatedUser } from "@/lib/api/auth";
import { getDocumensoClient } from "@/lib/documenso/client";
import { logError } from "@/lib/errors/logger";

/**
 * GET /api/admin/documents/signed-pdf?docId=123
 * Downloads a signed PDF from Documenso and streams it to the browser.
 */
export async function GET(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();

    if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
      return apiError("Admin access required", 403);
    }

    const docId = request.nextUrl.searchParams.get("docId");
    if (!docId) {
      return apiError("docId query parameter is required", 400);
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

    // Return PDF as downloadable file
    return new Response(pdfData as ArrayBuffer, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="signed-document-${docId}.pdf"`,
      },
    });
  } catch (err) {
    logError(err, { action: "admin/documents/signed-pdf" });
    return apiError("Failed to download signed PDF", 500);
  }
}
