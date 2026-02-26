import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { createSigningRequest, getTemplateRecipientId } from "@/lib/documenso/actions";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

const requestSchema = z.object({
  documentId: z.string().uuid("documentId must be a valid UUID"),
});

/**
 * POST /api/member/documents/signing-url
 * Generates a Documenso signing URL for a document assigned to the authenticated member.
 * Returns { signingUrl } for the mobile app to open in a WebView or native browser.
 */
export async function POST(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = requestSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const { documentId } = validated.data;

    // Use service client to check document exists and has a Documenso template
    const serviceClient = createServiceClient();

    const { data: doc } = await serviceClient
      .from("documents")
      .select("id, name, documenso_template_id, is_active")
      .eq("id", documentId)
      .single();

    if (!doc) {
      return apiError("Document not found", 404);
    }

    if (!doc.is_active) {
      return apiError("Document is no longer active", 400);
    }

    if (!doc.documenso_template_id) {
      return apiError("Document does not support e-signature", 400);
    }

    // Get the member's profile for name/email
    const { data: profile } = await serviceClient.from("profiles").select("email, name").eq("id", user.id).single();

    if (!profile?.email) {
      return apiError("Profile not found", 404);
    }

    // Generate Documenso signing token
    const recipientId = await getTemplateRecipientId(doc.documenso_template_id);
    const result = await createSigningRequest(
      doc.documenso_template_id,
      recipientId,
      profile.email,
      profile.name || profile.email,
    );

    // Construct a branded signing URL that embeds Documenso in our app chrome
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://app.wafflecamp.com";
    const signingUrl = `${baseUrl}/embed/sign?token=${result.token}&host=${encodeURIComponent(result.host)}`;

    return apiSuccess({ signingUrl });
  } catch (err) {
    logError(err, { action: "member/documents/signing-url" });

    // Surface Documenso-specific errors with a clear message
    const message = err instanceof Error ? err.message : "Failed to generate signing URL";
    return apiError(message, 500);
  }
}
