import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents } from "@playa-os/db/schema";
import { ConflictError, EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { deleteFile, getSignedDownloadUrl, uploadFile } from "@playa-os/portal-infra/storage/client";
import { and, eq, isNotNull } from "drizzle-orm";

import { renderDocumentContract } from "./admin";
import { buildContractSignedPdf } from "./contract-pdf";
import { existingSignatureWhere, NEEDS_EVENT_WAIVER, resolveMemberSigningTarget } from "./event-signature";
import { documentReadableByMember } from "./member-event-access";
import type { MemberSigningErrorCode, SignMemberDocumentSignature } from "./member-signing";
import { lockSigner, lockSigningTarget } from "./signing-lock";
import { randomUUID } from "node:crypto";

/** Strict contract signing keeps the source snapshot, signature and completed PDF together. */
export async function signContractDocument(input: {
  orgId: string;
  profileId: string;
  documentId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  signature?: SignMemberDocumentSignature;
  /** Verified org admin: exempt from the event-participation gate, like the member document page. */
  admin?: boolean;
  /** The request's resolved event, or null on the annual path (ADR-132). */
  renderedEventId: string | null;
}): Promise<
  | { ok: true; value: { id: string; signedAt: string; signedPdfPath: string } }
  | { ok: false; code: MemberSigningErrorCode; error: string }
> {
  const name = input.signature?.signerName?.trim();
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(input.signature?.dataUrl ?? "");
  if (!name || !match) return { ok: false, code: "validation", error: "Legal name and PNG signature are required" };
  const png = Buffer.from(match[1], "base64");
  if (png.length === 0 || png.length > 2 * 1024 * 1024)
    return { ok: false, code: "validation", error: "Signature image must be between 1 byte and 2 MB" };
  const id = randomUUID();
  const imagePath = `${input.orgId}/signatures/${input.profileId}/${id}.png`;
  const pdfPath = `${input.orgId}/signatures/${input.profileId}/${id}.pdf`;
  const uploaded: Array<[string, string]> = [];
  try {
    const value = await dbAdmin.transaction(async (tx) => {
      // The org and the signer's profile come before every other lock (signing-lock.ts, #2358 review).
      await lockSigner(tx, input.orgId, input.profileId);
      // Serialize signatures with edits/unpublishing of this document so the snapshot is exact.
      const [document] = await tx
        .select()
        .from(documents)
        .where(
          and(
            eq(documents.id, input.documentId),
            eq(documents.orgId, input.orgId),
            isNotNull(documents.publishedAt),
            eq(documents.isActive, true),
            input.admin ? undefined : documentReadableByMember(input.orgId, input.profileId),
          ),
        )
        .for("share");
      if (!document) return { ok: false as const, code: "not_found" as const, error: "Document not found" };
      // The same target rule as non-strict signing (playa-0i3qp.11.55 review): an event-less document
      // signed for event A carries the member's application to A, and only a signature for A is a
      // duplicate there.
      const target = await resolveMemberSigningTarget(
        input.orgId,
        input.profileId,
        document.eventId,
        input.renderedEventId,
        // Read inside the tx: the FOR SHARE lock above is held here, so a pooled read could deadlock.
        { admin: input.admin, db: tx },
      );
      if (target.kind === "needs_event_waiver")
        return { ok: false as const, code: "validation" as const, error: NEEDS_EVENT_WAIVER };
      if (target.kind === "event_unavailable")
        return { ok: false as const, code: "not_found" as const, error: "Event not found" };
      // ADR-132: an archived event is read-only; hold its row FOR SHARE until commit, after the
      // application the signature carries, re-checked under its lock.
      await lockSigningTarget(tx, input.orgId, input.profileId, target);
      const existing = await tx.query.documentSignatures.findFirst({
        columns: { id: true },
        where: existingSignatureWhere(input.orgId, input.profileId, input.documentId, target),
      });
      if (existing) return { ok: false as const, code: "conflict" as const, error: "Document is already signed" };
      const html = document.content ? (await renderDocumentContract(input.orgId, input.documentId)).html : null;
      const signedAt = new Date().toISOString();
      const pdf = await buildContractSignedPdf({
        documentName: document.name,
        htmlContent: html,
        filePath: document.filePath,
        externalUrl: document.externalUrl,
        signaturePngBuffer: png,
        legalName: name,
        signedAtLabel: signedAt,
        downloadDocumentsFile: async (path) => {
          const response = await fetch(await getSignedDownloadUrl("documents", path, 60), {
            signal: AbortSignal.timeout(10000),
          });
          if (!response.ok) throw new Error("Failed to download source document");
          return Buffer.from(await response.arrayBuffer());
        },
      });
      await uploadFile("signature-images", imagePath, png, "image/png");
      uploaded.push(["signature-images", imagePath]);
      await uploadFile("signed-pdfs", pdfPath, Buffer.from(pdf), "application/pdf");
      uploaded.push(["signed-pdfs", pdfPath]);
      await tx.insert(documentSignatures).values({
        id,
        documentId: input.documentId,
        userId: input.profileId,
        orgId: input.orgId,
        signerName: name,
        signatureType: input.signature?.type ?? "drawn",
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        signedContent: html ?? document.content,
        signedAt,
        signatureImagePath: imagePath,
        signedPdfPath: pdfPath,
        // The application gives an event-less document's signature its event (the sync trigger).
        ...(target.kind === "event_application" ? { applicationId: target.applicationId } : {}),
      });
      return { ok: true as const, value: { id, signedAt, signedPdfPath: pdfPath } };
    });
    return value;
  } catch (error) {
    await Promise.all(
      uploaded.map(([bucket, path]) =>
        deleteFile(bucket, path).catch((cleanupError) => logError(cleanupError, { action: "contractSigning.cleanup" })),
      ),
    );
    // An archived event is the caller's read-only refusal (403 EVENT_READ_ONLY), not a 500.
    if (error instanceof EventReadOnlyError) throw error;
    if (error instanceof ConflictError) return { ok: false, code: "conflict", error: error.message };
    const code =
      error && typeof error === "object" && "code" in error
        ? error.code
        : error instanceof Error && error.cause && typeof error.cause === "object" && "code" in error.cause
          ? error.cause.code
          : null;
    if (code === "23505") return { ok: false, code: "conflict", error: "Document is already signed" };
    logError(error, { action: "contractSigning", extra: { documentId: input.documentId, orgId: input.orgId } });
    return { ok: false, code: "internal", error: "Failed to build or store signed document" };
  }
}
