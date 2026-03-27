"use server";

import { and, eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { createDocumensoTemplate, deleteDocumensoTemplate } from "@/lib/documenso/actions";
import { db } from "@/lib/drizzle";
import { documentReminders, documentSignatures, documents } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";
import { deleteFile, getSignedDownloadUrl } from "@/lib/storage/client";

interface CreateDocumentData {
  name: string;
  description?: string;
  document_type: string;
  deadline?: string | null;
  file_path?: string | null;
  requires_esignature?: boolean;
}

export async function createDocument(data: CreateDocumentData) {
  const { orgId } = await requireAdminContext();
  const year = new Date().getFullYear();

  let documensoTemplateId: string | null = null;

  // Auto-create Documenso template when e-signature is required and a PDF is uploaded
  if (data.requires_esignature && data.file_path) {
    try {
      const downloadUrl = await getSignedDownloadUrl("documents", data.file_path);
      const downloadRes = await fetch(downloadUrl);

      if (!downloadRes.ok) {
        return { error: "Failed to download file for e-signature template creation" };
      }

      const fileBuffer = await downloadRes.arrayBuffer();
      const fileName = data.file_path.split("/").pop() || "document.pdf";
      const result = await createDocumensoTemplate(data.name, fileBuffer, fileName);
      documensoTemplateId = String(result.templateId);
    } catch (e) {
      return {
        error: `Failed to create e-signature template: ${e instanceof Error ? e.message : "Unknown error"}`,
      };
    }
  }

  try {
    await db.insert(documents).values({
      name: data.name,
      description: data.description || null,
      documentType: data.document_type,
      deadline: data.deadline || null,
      filePath: data.file_path || null,
      requiresEsignature: data.requires_esignature || false,
      documensoTemplateId,
      year,
      orgId,
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Failed to create document" };
  }

  invalidate.adminDocuments();
  return {
    success: true,
    documensoTemplateId: documensoTemplateId ? Number(documensoTemplateId) : undefined,
  };
}

export async function toggleDocumentActive(id: string, isActive: boolean) {
  const { orgId } = await requireAdminContext();

  try {
    await db
      .update(documents)
      .set({ isActive })
      .where(and(eq(documents.id, id), eq(documents.orgId, orgId)));
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Failed to toggle document" };
  }

  invalidate.adminDocuments();
  return { success: true };
}

export async function getDocumentDownloadUrl(filePath: string) {
  try {
    const url = await getSignedDownloadUrl("documents", filePath);
    return { url };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to generate download URL" };
  }
}

export async function deleteSignature(signatureId: string) {
  const { orgId } = await requireAdminContext();

  try {
    await db
      .delete(documentSignatures)
      .where(and(eq(documentSignatures.id, signatureId), eq(documentSignatures.orgId, orgId)));
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Failed to delete signature" };
  }

  invalidate.adminDocuments();
  invalidate.memberDocuments();
  return { success: true };
}

export async function deleteDocument(id: string) {
  const { orgId } = await requireAdminContext();

  // Get file path and Documenso template ID
  const doc = await db.query.documents.findFirst({
    where: and(eq(documents.id, id), eq(documents.orgId, orgId)),
    columns: { filePath: true, documensoTemplateId: true },
  });

  // Delete from Supabase Storage if exists
  if (doc?.filePath) {
    try {
      await deleteFile("documents", doc.filePath);
    } catch (err) {
      logError(err, { action: "deleteDocument.storage", extra: { documentId: id, filePath: doc.filePath } });
      // Non-blocking: continue with DB cleanup even if storage deletion fails
    }
  }

  // Delete linked Documenso template if exists
  if (doc?.documensoTemplateId) {
    try {
      await deleteDocumensoTemplate(doc.documensoTemplateId);
    } catch {
      // Non-blocking — template may already be deleted in Documenso
    }
  }

  // Delete signatures
  await db
    .delete(documentSignatures)
    .where(and(eq(documentSignatures.documentId, id), eq(documentSignatures.orgId, orgId)));

  // Delete reminders
  await db
    .delete(documentReminders)
    .where(and(eq(documentReminders.documentId, id), eq(documentReminders.orgId, orgId)));

  // Delete document
  try {
    await db.delete(documents).where(and(eq(documents.id, id), eq(documents.orgId, orgId)));
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Failed to delete document" };
  }

  invalidate.adminDocuments();
  return { success: true };
}

export async function updateDocument(id: string, data: { name: string; description: string | null }) {
  const { orgId } = await requireAdminContext();

  try {
    await db
      .update(documents)
      .set({ name: data.name, description: data.description })
      .where(and(eq(documents.id, id), eq(documents.orgId, orgId)));
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Failed to update document" };
  }

  invalidate.adminDocuments();
  return { success: true };
}

export async function getDocumentById(id: string) {
  const { orgId } = await requireAdminContext();

  const doc = await db.query.documents.findFirst({
    where: and(eq(documents.id, id), eq(documents.orgId, orgId)),
  });

  if (!doc) return { error: "Document not found" };
  return { document: doc };
}
