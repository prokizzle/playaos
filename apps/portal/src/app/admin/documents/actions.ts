"use server";

import { dbAdmin } from "@playa-os/db/client";
import { documentReminders, documentSignatures, documents, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getEffectiveEventFeatures } from "@playa-os/portal-data/org/event-features";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { deleteFile, getSignedDownloadUrl } from "@playa-os/portal-infra/storage/client";
import { and, eq, sql } from "drizzle-orm";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";
import { assertDocumentDeletable, assertDocumentWritable, assertSignatureWritable } from "@/lib/row-event-writable";

interface CreateDocumentData {
  name: string;
  description?: string;
  document_type: string;
  deadline?: string | null;
  file_path?: string | null;
  requires_esignature?: boolean;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A storage key is this camp's only when it is traversal-free and its first segment is the org id
 * (REST/API uploads) or the id of a profile in this org (portal uploads use `${profileId}/`,
 * see api/storage/upload-url). The key arrives from the client, so it is never trusted to sign or
 * delete another camp's object (PORTAL-02).
 */
async function isOrgOwnedStoragePath(orgId: string, path: string): Promise<boolean> {
  const parts = path.split("/");
  if (path.includes("\\") || parts.some((part) => part === "" || part === "." || part === "..")) return false;
  const [prefix] = parts;
  if (prefix === orgId) return true;
  if (!prefix || !UUID_PATTERN.test(prefix)) return false;
  const owner = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, prefix), eq(profiles.orgId, orgId)),
    columns: { id: true },
  });
  return Boolean(owner);
}

/**
 * `token` is the page's `eventScopeToken(scope)`. A document belongs to an event, so the annual
 * scope is refused. The year is the event scope's year, never the clock (ADR-132).
 */
export async function createDocument(token: string, data: CreateDocumentData) {
  return withErrorHandling(
    async () => {
      const context = await requireAdminContext();
      const { orgId } = context;
      const scope = await resolveRenderedEventScope(delegatedScopeActor(context, true), token, "manage");
      if (scope.kind !== "event") throw new ValidationError("Select an event before publishing a document.");
      const { event: selectedEvent, year } = scope;
      // The rendered event's own features, not the org's: the event may disable documents.
      const features = await getEffectiveEventFeatures(orgId, selectedEvent.id);
      if (!features?.DocumentManagement) throw new NotFoundError("Event");
      if (data.file_path && !(await isOrgOwnedStoragePath(orgId, data.file_path))) {
        throw new ValidationError("Document file must belong to this camp");
      }

      await dbAdmin.insert(documents).values({
        name: data.name,
        eventId: selectedEvent.id,
        description: data.description || null,
        documentType: data.document_type,
        deadline: data.deadline || null,
        filePath: data.file_path || null,
        requiresEsignature: data.requires_esignature || false,
        year,
        orgId,
        isActive: true,
        publishedAt: new Date().toISOString(),
      });

      invalidate.adminDocuments();
    },
    { action: "createDocument" },
  );
}

export async function toggleDocumentActive(id: string, isActive: boolean) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      // An archived event's documents are read-only (ADR-132). Pre-check: no transaction here.
      await assertDocumentWritable(orgId, id);

      await dbAdmin
        .update(documents)
        .set({ isActive, ...(isActive ? { publishedAt: sql`coalesce(${documents.publishedAt}, now())` } : {}) })
        .where(and(eq(documents.id, id), eq(documents.orgId, orgId)));

      invalidate.adminDocuments();
    },
    { action: "toggleDocumentActive" },
  );
}

export async function getDocumentDownloadUrl(filePath: string) {
  // Layout does not run for Server Action POSTs — require admin before signing.
  const { orgId } = await requireAdminContext();
  try {
    // filePath is client-supplied — verify it belongs to a document in this org
    // before signing, so one org's admin can't request another org's file by path.
    const owned = await dbAdmin.query.documents.findFirst({
      where: and(eq(documents.filePath, filePath), eq(documents.orgId, orgId)),
      columns: { id: true },
    });
    if (!owned || !(await isOrgOwnedStoragePath(orgId, filePath))) return { error: "Document not found" };

    const url = await getSignedDownloadUrl("documents", filePath);
    return { url };
  } catch (err) {
    logError(err, { action: "getDocumentDownloadUrl" });
    return { error: err instanceof Error ? err.message : "Failed to generate download URL" };
  }
}

export async function deleteSignature(signatureId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      // Read-only when the signature (or, failing that, its document) is on an archived event (ADR-132).
      // Pre-check.
      await assertSignatureWritable(orgId, signatureId);

      await dbAdmin
        .delete(documentSignatures)
        .where(and(eq(documentSignatures.id, signatureId), eq(documentSignatures.orgId, orgId)));

      invalidate.adminDocuments();
      invalidate.memberDocuments();
    },
    { action: "deleteSignature" },
  );
}

export async function deleteDocument(id: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const doc = await dbAdmin.query.documents.findFirst({
        where: and(eq(documents.id, id), eq(documents.orgId, orgId)),
        columns: { filePath: true, eventId: true },
      });

      if (!doc) throw new NotFoundError("Document");
      // Refuse before the storage delete, so an archived event's file and signatures survive (ADR-132).
      // A reusable document can hold an archived event's signatures, so those are checked too. Pre-check.
      await assertDocumentDeletable(orgId, id, doc.eventId ?? null);

      if (doc.filePath && !(await isOrgOwnedStoragePath(orgId, doc.filePath))) {
        logError(new Error("Refusing to delete a storage object outside the camp"), {
          action: "deleteDocument.storage",
          extra: { documentId: id },
        });
      } else if (doc.filePath) {
        try {
          await deleteFile("documents", doc.filePath);
        } catch (err) {
          logError(err, { action: "deleteDocument.storage", extra: { documentId: id, filePath: doc.filePath } });
        }
      }

      await dbAdmin
        .delete(documentSignatures)
        .where(and(eq(documentSignatures.documentId, id), eq(documentSignatures.orgId, orgId)));

      await dbAdmin
        .delete(documentReminders)
        .where(and(eq(documentReminders.documentId, id), eq(documentReminders.orgId, orgId)));

      await dbAdmin.delete(documents).where(and(eq(documents.id, id), eq(documents.orgId, orgId)));

      invalidate.adminDocuments();
    },
    { action: "deleteDocument" },
  );
}

export async function updateDocument(id: string, data: { name: string; description: string | null }) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      await assertDocumentWritable(orgId, id);

      await dbAdmin
        .update(documents)
        .set({ name: data.name, description: data.description })
        .where(and(eq(documents.id, id), eq(documents.orgId, orgId)));

      invalidate.adminDocuments();
    },
    { action: "updateDocument" },
  );
}

export async function getDocumentById(id: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const doc = await dbAdmin.query.documents.findFirst({
        where: and(eq(documents.id, id), eq(documents.orgId, orgId)),
      });

      if (!doc) throw new NotFoundError("Document");
      return { document: doc };
    },
    { action: "getDocumentById" },
  );
}
