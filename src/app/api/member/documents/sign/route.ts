import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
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
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = signDocumentSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const { documentId } = validated.data;

    // Verify the document exists and is active
    const { data: document } = await supabase
      .from("documents")
      .select("id, document_type, is_active")
      .eq("id", documentId)
      .single();

    if (!document) {
      return apiError("Document not found", 404);
    }

    if (!document.is_active) {
      return apiError("Document is no longer active", 400);
    }

    // Check for existing signature (prevent duplicates)
    const { data: existing } = await supabase
      .from("document_signatures")
      .select("id")
      .eq("document_id", documentId)
      .eq("user_id", user.id)
      .single();

    if (existing) {
      return apiError("Document already signed", 409);
    }

    // Insert signature
    const { error: insertError } = await supabase.from("document_signatures").insert({
      document_id: documentId,
      user_id: user.id,
      ip_address: request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip"),
    });

    if (insertError) {
      throw insertError;
    }

    return apiSuccess({ success: true }, 201);
  } catch (error) {
    logError(error, { action: "member/documents/sign" });
    return apiError("Failed to sign document", 500);
  }
}
