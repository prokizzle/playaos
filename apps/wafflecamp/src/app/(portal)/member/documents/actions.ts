"use server";

import { headers } from "next/headers";

import type { MemberDocumentPage } from "@playaos/api-client";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";
import { parsePageScope } from "@/lib/playaos/member-page-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";

import { toMemberDocumentPage } from "./document-page";

/**
 * Reload the documents page in the scope it rendered for: the page binds that scope (#2509 review
 * round 5). Without one the API selects its active camp year; the year argument is only used by the
 * frozen legacy backend.
 */
export async function loadMemberDocumentPage(rendered?: unknown): Promise<MemberDocumentPage> {
  const scope = parsePageScope(rendered);
  const { domains, member } = await requirePlayaosMember();
  const page = await domains.documents.getMemberPage(new Date().getFullYear(), member.id, scope);
  return toMemberDocumentPage(page);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Sign a document. `eventId` is the event the page that offered it resolved to
 * (`MemberDocumentPage.eventId`, the onboarding snapshot's `eventId`); the API re-authorizes it
 * against the member's participation and the event's archived state. Absent or null signs annual.
 */
export async function signDocument(
  documentId: string,
  signatureDataUrl: string,
  legalName: string,
  eventId?: string | null,
): Promise<Result<{ signatureId: string }>> {
  return withErrorHandling(
    async () => {
      if (eventId != null && !UUID.test(eventId)) throw new ValidationError("Invalid event");
      const { domains, member } = await requirePlayaosMember();

      // Get audit trail data
      const headersList = await headers();
      const rawIp = headersList.get("x-forwarded-for") || headersList.get("x-real-ip") || "unknown";
      const ip = rawIp.split(",")[0]?.trim() || "unknown";
      const userAgent = headersList.get("user-agent") || "unknown";

      const signatureId = await domains.documents.sign(
        documentId,
        signatureDataUrl,
        legalName,
        member.id,
        { ipAddress: ip, userAgent },
        eventId,
      );

      invalidate.memberDocuments();
      track(member.id, EVENTS.DOCUMENT_SIGNED, { documentId });

      return { signatureId };
    },
    { action: "signDocument" },
  );
}

async function resolveDocumentSignedUrl(filePath: string, options?: { download?: boolean }): Promise<{ url: string }> {
  const { domains } = await requirePlayaosMember();
  return domains.documents.sourceDownloadUrl(filePath, options);
}

export async function getDocumentDownloadUrl(filePath: string): Promise<Result<{ url: string }>> {
  return withErrorHandling(() => resolveDocumentSignedUrl(filePath), { action: "getDocumentDownloadUrl" });
}

/**
 * Signed URL that forces a browser download (Content-Disposition: attachment)
 * rather than inline preview. Used by the document Download buttons so reference
 * documents can be saved directly — on mobile this is the only way to open them,
 * since the inline viewer is desktop-only.
 */
export async function getDocumentAttachmentUrl(filePath: string): Promise<Result<{ url: string }>> {
  return withErrorHandling(() => resolveDocumentSignedUrl(filePath, { download: true }), {
    action: "getDocumentAttachmentUrl",
  });
}

export async function getSignedCopyUrl(signatureId: string): Promise<Result<{ url: string }>> {
  return withErrorHandling(
    async () => {
      if (!signatureId || !/^[0-9a-f-]{36}$/i.test(signatureId)) {
        throw new ValidationError("Invalid signature ID");
      }

      const { domains, member } = await requirePlayaosMember();
      return domains.documents.signedCopyUrl(signatureId, member.id);
    },
    { action: "getSignedCopyUrl" },
  );
}
