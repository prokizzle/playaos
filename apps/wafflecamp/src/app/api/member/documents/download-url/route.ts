import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { getSignedUrlForActiveDocumentFile } from "@/lib/documents/document-signed-url";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";

const downloadUrlSchema = z.object({
  filePath: z
    .string({ error: (issue) => (issue.input === undefined ? "filePath is required" : "filePath must be a string") })
    .min(1, "filePath is required"),
});

/**
 * POST /api/member/documents/download-url
 * Returns a signed download URL for a document file.
 * Body: { filePath: string } — must match an active document's file_path for the current year.
 */
export const POST = async (request: NextRequest) => {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request);
    if (auth instanceof Response) return auth;
    try {
      const parsed = downloadUrlSchema.safeParse(await request.json());
      if (!parsed.success) return apiError(parsed.error.issues[0].message, 400);
      const { filePath } = parsed.data;
      if (filePath.includes("..") || filePath.startsWith("/") || filePath.startsWith("\\"))
        return apiError("Invalid file path", 400);
      return apiSuccess(await auth.domains.documents.sourceDownloadUrl(filePath));
    } catch (error) {
      if (error instanceof ApiClientError) return apiError(error.message, error.status, error);
      if (error instanceof SyntaxError) return apiError("Invalid JSON body", 400);
      logError(error, { action: "member/documents/download-url" });
      return apiError("Request failed", 500);
    }
  }
  const { user, supabase, error: authError } = await getAuthenticatedUser(request);

  if (authError || !user || !supabase) {
    return apiError(authError || "Unauthorized", 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("Invalid JSON", 400);
  }

  const validated = downloadUrlSchema.safeParse(body);
  if (!validated.success) {
    return apiError(validated.error.issues[0].message, 400);
  }

  const { filePath } = validated.data;

  // Prevent path traversal
  if (filePath.includes("..") || filePath.startsWith("/") || filePath.startsWith("\\")) {
    return apiError("Invalid file path", 400);
  }

  const currentYear = new Date().getFullYear();

  try {
    const result = await getSignedUrlForActiveDocumentFile(supabase, filePath, currentYear);

    if (result.ok) {
      return apiSuccess({ url: result.url });
    }
    if (result.kind === "not_found") {
      return apiError("Document not found", 404);
    }
    if (result.kind === "lookup_error") {
      logError(result.cause, {
        action: "member/documents/download-url",
        extra: { stage: "document_lookup", filePath },
      });
      return apiError("Failed to generate download URL", 500);
    }
    logError(result.cause, {
      action: "member/documents/download-url",
      extra: { stage: "create_signed_url", filePath },
    });
    return apiError("Failed to generate download URL", 500);
  } catch (err) {
    logError(err, { action: "member/documents/download-url" });
    return apiError("Failed to generate download URL", 500);
  }
};
