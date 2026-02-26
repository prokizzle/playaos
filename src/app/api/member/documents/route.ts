import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";

/**
 * GET /api/member/documents
 * Returns active documents and the user's signature status for each.
 */
export async function GET(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const currentYear = new Date().getFullYear();

    // Get active documents for the current year
    const { data: documents, error: docsError } = await supabase
      .from("documents")
      .select(
        `
        id,
        name,
        description,
        document_type,
        file_path,
        deadline,
        year,
        is_active,
        document_signatures(id, signed_at, user_id)
      `,
      )
      .eq("is_active", true)
      .eq("year", currentYear)
      .order("document_type", { ascending: true })
      .order("name", { ascending: true });

    if (docsError) {
      throw docsError;
    }

    let unsignedCount = 0;

    const mapped = (documents || []).map((doc) => {
      const userSignature = doc.document_signatures?.find((sig: { user_id: string }) => sig.user_id === user.id);
      const isRequired = doc.document_type === "required";
      if (isRequired && !userSignature) {
        unsignedCount++;
      }

      return {
        id: doc.id,
        title: doc.name,
        description: doc.description,
        type: doc.document_type === "required" ? "agreement" : "reference",
        status: userSignature ? "signed" : "pending",
        url: doc.file_path,
        signedAt: userSignature?.signed_at || null,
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
