import { type NextRequest, NextResponse } from "next/server";

import { signMemberDocument } from "@playa-os/portal-data/documents/member-signing";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { isAdminRole } from "@playa-os/shared";
import { z } from "zod";

import { getMemberApiEventScope, isRefusedForArchivedEvent } from "@/lib/member-api-scope";
import { apiEventScopeError } from "@/lib/request-event-scope";

const signDocumentSchema = z.object({
  documentId: z.string().min(1, "documentId is required"),
});

/**
 * POST /api/member/documents/sign
 * Signs a document for the authenticated member. Body: { documentId: string }
 *
 * The request's event scope (ADR-132: `?eventId=`, else the configured camp year) decides where the
 * signature goes, through the same `signMemberDocument` the v1 API uses (playa-0i3qp.11.55). On
 * event A an event-less document signs for A through the member's application, so an older
 * event-less signature does not make it "already signed"; with no application to A it is refused
 * with 400. An ambiguous year is 409 EVENT_REQUIRED, and an archived event 403 EVENT_READ_ONLY.
 *
 * A signed-PDF failure is logged and does not roll back the signature (PLA-488).
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const validated = signDocumentSchema.safeParse(await request.json());
    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const scope = await getMemberApiEventScope(user);
    // A member scope admits only published events, so an archived one is refused here, before
    // signMemberDocument could report it read-only. Answer it as that refusal (#2358 review).
    if (scope.kind !== "event" && scope.kind !== "annual" && (await isRefusedForArchivedEvent(user, scope))) {
      throw new EventReadOnlyError();
    }
    const scopeError = apiEventScopeError(scope);
    if (scopeError) return scopeError;
    if (scope.kind !== "event" && scope.kind !== "annual") return apiError("Unresolved event scope", 500);

    const forwardedFor = request.headers.get("x-forwarded-for");
    const ipAddress = forwardedFor?.split(",")[0]?.trim() || request.headers.get("x-real-ip");

    const result = await signMemberDocument({
      orgId: user.orgId,
      profileId: user.id,
      email: user.email,
      documentId: validated.data.documentId,
      ipAddress,
      admin: isAdminRole(user.role),
      renderedEventId: scope.kind === "event" ? scope.event.id : null,
    });
    if (!result.ok) {
      if (result.code === "not_found") return apiError("Document not found", 404);
      if (result.code === "conflict") return apiError(result.error, 409);
      if (result.code === "validation") return apiError(result.error, 400);
      return apiError("Failed to sign document", 500);
    }

    return apiSuccess({ success: true, signatureId: result.value.id }, 201);
  } catch (error) {
    // The portal's read-only shape (member/application route): the code survives, not just the message.
    if (error instanceof EventReadOnlyError) {
      return NextResponse.json({ error: error.message, code: "EVENT_READ_ONLY" }, { status: 403 });
    }
    logError(error, { action: "member/documents/sign" });
    return apiError("Failed to sign document", 500);
  }
}
