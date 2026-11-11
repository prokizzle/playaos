import type { NextRequest } from "next/server";

import { isSignableDocumentType } from "@playa-os/portal-data/documents/document-types";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { getMemberScopeDocuments } from "@/app/member/documents/load-member-documents";
import { getMemberApiEventScope, memberScopeNotice } from "@/lib/member-api-scope";
import { apiEventScopeError } from "@/lib/request-event-scope";

/**
 * GET /api/member/documents
 * Returns the request scope's active documents and the member's signature status for each.
 *
 * The scope is the request's (ADR-132: `?eventId=`, else the configured camp year; an ambiguous year
 * is 409 EVENT_REQUIRED), never the server clock. Documents and signed state come from the same
 * `getMemberScopeDocuments` the documents page uses (playa-0i3qp.11.55): on event A an event-less
 * document counts as signed only through a signature for A, as the event gate reads it, so the
 * mobile list does not show a waiver as signed while the gate blocks the member.
 *
 * An event-less document the member cannot sign for event A (no application to A) is `unavailable`,
 * with `signUnavailableReason`: not an actionable `pending` row the sign route would refuse, and not
 * counted as unsigned, so it never blocks the mobile onboarding gate (#2358 review).
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const scope = await getMemberApiEventScope(user);
    // No event of the configured year is open to this member: the web documents page shows the
    // notice and no list, so this answers an empty list with it (playa-0i3qp.11.2.61).
    const scopeNotice = memberScopeNotice(scope);
    if (scopeNotice) return apiSuccess({ documents: [], unsignedCount: 0, scopeNotice });
    const scopeError = apiEventScopeError(scope);
    if (scopeError) return scopeError;
    if (scope.kind !== "event" && scope.kind !== "annual") return apiError("Unresolved event scope", 500);

    // The list's existing order: by type, then name.
    const docs = (await getMemberScopeDocuments(user.orgId, user.id, scope)).toSorted(
      (a, b) => a.document_type.localeCompare(b.document_type) || a.name.localeCompare(b.name),
    );

    let unsignedCount = 0;
    const mapped = docs.map((doc) => {
      const isRequired = isSignableDocumentType(doc.document_type);
      const unavailableReason = doc.is_signed ? null : (doc.sign_unavailable_reason ?? null);
      if (isRequired && !doc.is_signed && !unavailableReason) unsignedCount++;
      return {
        id: doc.id,
        title: doc.name,
        description: doc.description,
        type: isRequired ? "agreement" : "reference",
        status: doc.is_signed ? "signed" : unavailableReason ? "unavailable" : "pending",
        signUnavailableReason: unavailableReason,
        url: doc.file_path,
        signedAt: doc.signed_at,
        dueDate: doc.deadline,
        isRequired,
      };
    });

    return apiSuccess({ documents: mapped, unsignedCount });
  } catch (error) {
    logError(error, { action: "member/documents" });
    return apiError("Failed to fetch documents", 500);
  }
}
