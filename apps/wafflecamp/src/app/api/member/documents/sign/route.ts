import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { loadMemberDocumentPage } from "@/lib/documents/member-document-page";
import {
  MAX_SIGNATURE_DATA_URL_LENGTH,
  SIGNATURE_DATA_URL_PREFIX,
  saveDocumentSignature,
} from "@/lib/documents/signatures";
import { ActionError } from "@/lib/errors/errors";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";

const signDocumentSchema = z.object({
  documentId: z.string().min(1, "documentId is required"),
  signatureDataUrl: z
    .string()
    .min(1, "Signature image is required")
    .startsWith(SIGNATURE_DATA_URL_PREFIX)
    .max(MAX_SIGNATURE_DATA_URL_LENGTH, "Signature data too large"),
  legalName: z.string().trim().min(1, "Legal name is required"),
  /**
   * The `eventId` GET /api/member/documents returned; null signs annual. Absent (a mobile build from
   * before the field) signs in the scope that GET would read now, never annual by default.
   */
  eventId: z.string().uuid().nullish(),
});

/**
 * POST /api/member/documents/sign
 * Signs a document for the authenticated member with a drawn signature.
 * Body: { documentId: string, signatureDataUrl: string, legalName: string, eventId?: string | null }
 * With no eventId, signs in the scope of the member's documents page (the scope GET lists).
 */
export async function POST(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request);
    if (auth instanceof Response) return auth;
    try {
      const parsed = signDocumentSchema.safeParse(await request.json());
      if (!parsed.success) return apiError(parsed.error.issues[0].message, 400);
      const { documentId, signatureDataUrl, legalName } = parsed.data;
      const eventId =
        parsed.data.eventId !== undefined
          ? parsed.data.eventId
          : (await loadMemberDocumentPage(auth.domains.documents, auth.member.id)).eventId;
      const signatureId = await auth.domains.documents.sign(
        documentId,
        signatureDataUrl,
        legalName,
        auth.member.id,
        {
          ipAddress: (request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip") || "unknown")
            .split(",")[0]
            .trim(),
          userAgent: request.headers.get("user-agent") || "unknown",
        },
        eventId,
      );
      return apiSuccess({ success: true, signatureId }, 201);
    } catch (error) {
      if (error instanceof ApiClientError) return apiError(error.message, error.status, error);
      if (error instanceof SyntaxError) return apiError("Invalid JSON body", 400);
      logError(error, { action: "member/documents/sign" });
      return apiError("Request failed", 500);
    }
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = signDocumentSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { documentId, signatureDataUrl, legalName } = validated.data;
    const userAgent = request.headers.get("user-agent") || "unknown";
    const rawIp = request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip") || "unknown";
    const ip = rawIp.split(",")[0].trim() || "unknown";

    const signatureId = await saveDocumentSignature({
      dbClient: supabase,
      storageClient: supabase,
      documentId,
      userId: user.id,
      signatureDataUrl,
      legalName,
      ipAddress: ip,
      userAgent,
    });

    return apiSuccess({ success: true, signatureId }, 201);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return apiError("Invalid JSON body", 400);
    }

    if (error instanceof ActionError) {
      const status = getStatusCodeForActionError(error.code);

      if (status >= 500) {
        logError(error, { action: "member/documents/sign", extra: { code: error.code } });
        return apiError("Failed to sign document", 500);
      }

      return apiError(error.message, status);
    }

    logError(error, { action: "member/documents/sign" });
    return apiError("Failed to sign document", 500);
  }
}

function getStatusCodeForActionError(code: ActionError["code"]): number {
  switch (code) {
    case "NOT_FOUND":
      return 404;
    case "VALIDATION":
      return 400;
    case "CONFLICT":
      return 409;
    case "AUTH_REQUIRED":
      return 401;
    case "FORBIDDEN":
      return 403;
    default:
      return 500;
  }
}
