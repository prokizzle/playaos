"use server";

import { headers } from "next/headers";

import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents } from "@playa-os/db/schema";
import type { EventAccessActor } from "@playa-os/portal-auth";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, identifyFromDb, track } from "@playa-os/portal-data/analytics";
import { sourceDocumentDownloadUrl } from "@playa-os/portal-data/documents/admin";
import {
  existingSignatureWhere,
  NEEDS_EVENT_WAIVER,
  resolveSigningTarget,
  signatureOwnerColumns,
} from "@playa-os/portal-data/documents/event-signature";
import { documentReadableByMember } from "@playa-os/portal-data/documents/member-event-access";
import { buildSignedPdf } from "@playa-os/portal-data/documents/signed-pdf";
import { lockSigner, lockSigningTarget } from "@playa-os/portal-data/documents/signing-lock";
import type { SignatureType, WaiverContent } from "@playa-os/portal-data/waivers/types";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { uploadFile } from "@playa-os/portal-infra/storage/client";
import { isAdminRole } from "@playa-os/shared";
import { and, eq, isNotNull } from "drizzle-orm";

import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { type RenderableEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";

import { randomUUID } from "node:crypto";

interface SignatureData {
  dataUrl: string;
  type: SignatureType;
  signerName: string;
}

/** A signing form rendered for a scope that is no longer current. */
const STALE_SIGN_SCOPE = "This page is out of date. Reload it and sign again.";

/**
 * Sign a document for the acting member in the scope the page rendered (ADR-129, ADR-132). The page
 * binds `scopeToken` (eventScopeToken); it is re-authorized here, never read from the request's
 * event selection. An event-less document signed on event A's page signs for A through the member's
 * application to A (playa-0i3qp.11.49); with no application it cannot count for A and is refused.
 */
export async function signDocument(scopeToken: string, documentId: string, signatureData?: SignatureData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, email, role } = await requireOrgContext();
      const scope = await renderedSigningScope({ orgId, profileId, role }, scopeToken);

      const document = await dbAdmin.query.documents.findFirst({
        columns: { id: true, orgId: true, source: true, filePath: true, content: true, eventId: true, year: true },
        // A member signs only an event document of a published event they take part in (ADR-132).
        where: and(
          eq(documents.id, documentId),
          eq(documents.orgId, orgId),
          eq(documents.isActive, true),
          isNotNull(documents.publishedAt),
          isAdminRole(role) ? undefined : documentReadableByMember(orgId, profileId),
        ),
      });
      if (!document) throw new NotFoundError("Document");

      const target = await resolveSigningTarget(
        orgId,
        profileId,
        document.eventId,
        scope.kind === "event" ? scope.event.id : null,
      );
      if (target.kind === "needs_event_waiver") throw new ValidationError(NEEDS_EVENT_WAIVER);

      // Check not already signed; on an event page a legacy signature does not cover the event.
      const existing = await dbAdmin.query.documentSignatures.findFirst({
        where: existingSignatureWhere(orgId, profileId, documentId, target),
        columns: { id: true },
      });

      if (existing) throw new ConflictError("Already signed");

      // Get IP address for audit
      const headersList = await headers();
      const ip = headersList.get("x-forwarded-for")?.split(",")[0] || "unknown";

      // Upload signature PNG to storage for buildSignedPdf.
      let signatureImagePath: string | undefined;
      if (signatureData?.dataUrl) {
        const base64Data = signatureData.dataUrl.replace(/^data:image\/\w+;base64,/, "");
        const signatureBuffer = Buffer.from(base64Data, "base64");
        // One key per signing attempt: a member can hold a legacy and an event signature on one
        // document, and a shared key would overwrite the other row's image (and a delete of either
        // row would remove it).
        signatureImagePath = `${orgId}/signatures/${profileId}/${documentId}/${randomUUID()}.png`;
        await uploadFile("signature-images", signatureImagePath, signatureBuffer, "image/png");
      }

      // Insert signature row first; PDF generation failures below do not roll it back.
      // ADR-132: an archived event is read-only, and a signature is a write to it. The signature takes
      // the document's event, or the event of the application or participation it carries
      // (sync_document_signature_event_id). The target was resolved from unlocked reads, before the
      // upload above, so lock it in lattice order (signing-lock.ts) and re-check it: an application
      // that moved, or a participation cancelled or declined meanwhile, is a ConflictError. The event
      // is held FOR SHARE until commit so an archive in flight waits; an annual signature has none.
      const signatureRow = await dbAdmin.transaction(async (tx) => {
        await lockSigner(tx, orgId, profileId);
        await lockSigningTarget(tx, orgId, profileId, target);
        const [inserted] = await tx
          .insert(documentSignatures)
          .values({
            documentId,
            userId: profileId,
            ipAddress: ip,
            orgId,
            signatureImagePath,
            signatureType: signatureData?.type ?? "checkbox",
            signerName: signatureData?.signerName ?? email ?? "Member",
            // The application gives an event-less document's signature its event (the sync trigger).
            ...signatureOwnerColumns(target),
          })
          .returning({ id: documentSignatures.id, signedAt: documentSignatures.signedAt });
        return inserted;
      });

      try {
        const { pdfPath } = await buildSignedPdf({
          document: {
            id: document.id,
            orgId: document.orgId,
            source: (document.source ?? "uploaded") as "generated" | "uploaded",
            filePath: document.filePath ?? null,
            content: (document.content ?? null) as WaiverContent | null,
            eventId: document.eventId,
            year: document.year,
          },
          signature: {
            id: signatureRow.id,
            signerName: signatureData?.signerName ?? email ?? "Member",
            signedAt: signatureRow.signedAt ?? new Date().toISOString(),
            ipAddress: ip,
            signatureType: signatureData?.type ?? "checkbox",
            signatureImagePath,
          },
        });
        await dbAdmin
          .update(documentSignatures)
          .set({ signedPdfPath: pdfPath })
          .where(and(eq(documentSignatures.id, signatureRow.id), eq(documentSignatures.orgId, orgId)));
      } catch (pdfError) {
        logError(pdfError, {
          action: "signDocument/buildSignedPdf",
          extra: { signatureId: signatureRow.id, documentId, orgId },
        });
      }

      invalidate.memberDocuments();
      identifyFromDb(profileId);
      track(profileId, EVENTS.DOCUMENT_SIGNED, { documentId });
    },
    { action: "signDocument" },
  );
}

/** Re-authorize the bound scope token; a stale or tampered one is a ValidationError for the form. */
async function renderedSigningScope(actor: EventAccessActor, scopeToken: string): Promise<RenderableEventScope> {
  try {
    // A signature is a write to the rendered event, so an archived event is refused here too.
    return await resolveRenderedEventScope(actor, scopeToken, "read_member_event", {
      ...MEMBER_EVENT_OPTIONS,
      access: "write",
    });
  } catch (error) {
    if (error instanceof ForbiddenError) throw new ValidationError(STALE_SIGN_SCOPE);
    throw error;
  }
}

export async function getDocumentDownloadUrl(filePath: string) {
  try {
    const { orgId, profileId } = await requireOrgContext();
    return await sourceDocumentDownloadUrl({ orgId, filePath, admin: false, profileId });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to generate download URL" };
  }
}
