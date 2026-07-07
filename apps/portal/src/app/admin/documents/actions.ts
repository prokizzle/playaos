"use server";

import { dbAdmin } from "@playa-os/db/client";
import { documentReminders, documentSignatures, documents } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { deleteFile, getSignedDownloadUrl } from "@playa-os/portal-infra/storage/client";
import { and, eq } from "drizzle-orm";

interface CreateDocumentData {
  name: string;
  description?: string;
  document_type: string;
  deadline?: string | null;
  file_path?: string | null;
  requires_esignature?: boolean;
}

export async function createDocument(data: CreateDocumentData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const year = new Date().getFullYear();

      await dbAdmin.insert(documents).values({
        name: data.name,
        description: data.description || null,
        documentType: data.document_type,
        deadline: data.deadline || null,
        filePath: data.file_path || null,
        requiresEsignature: data.requires_esignature || false,
        year,
        orgId,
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

      await dbAdmin
        .update(documents)
        .set({ isActive })
        .where(and(eq(documents.id, id), eq(documents.orgId, orgId)));

      invalidate.adminDocuments();
    },
    { action: "toggleDocumentActive" },
  );
}

export async function getDocumentDownloadUrl(filePath: string) {
  try {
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
        columns: { filePath: true },
      });

      if (!doc) throw new NotFoundError("Document");

      if (doc.filePath) {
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
