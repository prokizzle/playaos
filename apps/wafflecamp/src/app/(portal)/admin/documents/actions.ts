"use server";

import { z } from "zod";

import { invalidate } from "@/lib/cache";
import { ActionError, AuthError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { GOOGLE_DRIVE_SCOPES } from "@/lib/google/constants";
import { getFilePath, isFolder, listFiles } from "@/lib/google/drive";
import { hasAllScopes } from "@/lib/google/scopes";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";
import { getPlayaos } from "@/lib/playaos";
import { getCurrentMember } from "@/lib/playaos/current-member";
import {
  createContractSchema,
  createDocumentSchema,
  saveSectionsSchema,
  updateContractSchema,
  updateDocumentMetadataSchema,
  updateDocumentSchema,
} from "@/lib/playaos/domains/documents-inputs";
import { getPlayaosPortalUrl } from "@/lib/playaos/env";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { getMemberToken } from "@/lib/playaos/token";
import { requireAdminProfile } from "@/lib/queries/profiles";
import { createServiceClient } from "@/lib/supabase/server";
import type { ContractSection, DocumentRow, GoogleDriveItem } from "@/types/documents";

const GOOGLE_DRIVE_ID_REGEX = /^[A-Za-z0-9_-]+$/;

export async function createDocument(data: z.input<typeof createDocumentSchema>): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const parsed = createDocumentSchema.parse(data);
      const { documents } = await requirePlayaosAdmin();
      await documents.createDocument(parsed);
      invalidate.adminDocuments();
    },
    { action: "createDocument" },
  );
}

export async function createContract(data: z.input<typeof createContractSchema>): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const parsed = createContractSchema.parse(data);
      const { documents } = await requirePlayaosAdmin();
      await documents.createContract(parsed);
      invalidate.adminDocuments();
    },
    { action: "createContract" },
  );
}

export async function updateContract(id: string, data: z.input<typeof updateContractSchema>): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const parsed = updateContractSchema.parse(data);
      const { documents } = await requirePlayaosAdmin();
      await documents.updateContract(id, parsed);
      invalidate.adminDocuments();
    },
    { action: "updateContract" },
  );
}

export async function toggleDocumentActive(id: string, isActive: boolean): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { documents } = await requirePlayaosAdmin();
      await documents.toggleDocumentActive(id, isActive);
      invalidate.adminDocuments();
    },
    { action: "toggleDocumentActive" },
  );
}

export async function getDocumentDownloadUrl(filePath: string): Promise<Result<{ url: string }>> {
  return withErrorHandling(
    async () => {
      const { documents } = await requirePlayaosAdmin();
      return documents.getDocumentDownloadUrl(filePath);
    },
    { action: "getDocumentDownloadUrl" },
  );
}

/**
 * Signed URL for the stored artifact: a legacy signed PDF in `documents`, or a PNG / newer signed PDF in `signatures`.
 */
export async function getSignatureDownloadUrl(signatureId: string): Promise<Result<{ url: string; fileName: string }>> {
  return withErrorHandling(
    async () => {
      const { documents } = await requirePlayaosAdmin();
      return documents.getSignatureDownloadUrl(signatureId);
    },
    { action: "getSignatureDownloadUrl" },
  );
}

export async function deleteSignature(signatureId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { documents } = await requirePlayaosAdmin();
      await documents.deleteSignature(signatureId);
      invalidate.adminDocuments();
      invalidate.memberDocuments();
    },
    { action: "deleteSignature" },
  );
}

export async function deleteDocument(id: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { documents } = await requirePlayaosAdmin();
      await documents.deleteDocument(id);
      invalidate.adminDocuments();
    },
    { action: "deleteDocument" },
  );
}

export async function updateDocument(id: string, data: z.input<typeof updateDocumentSchema>): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const parsed = updateDocumentSchema.parse(data);
      const { documents } = await requirePlayaosAdmin();
      await documents.updateDocument(id, parsed);
      invalidate.adminDocuments();
    },
    { action: "updateDocument" },
  );
}

export async function getDocumentById(id: string): Promise<Result<{ document: DocumentRow }>> {
  return withErrorHandling(
    async () => {
      const member = await getCurrentMember();
      if (!member) throw new AuthError();
      if (member.role !== "admin" && member.role !== "super_admin") {
        throw new ForbiddenError("Admin access required");
      }
      const memberToken = await getMemberToken();
      if (!memberToken) throw new ActionError("Member session required", "AUTH_REQUIRED");
      const document = await getPlayaos(memberToken).documents.getById(id);
      if (!document) throw new NotFoundError("Document not found");
      return { document };
    },
    { action: "getDocumentById" },
  );
}

export async function browseGoogleDrive(
  folderId?: string,
  searchQuery?: string,
): Promise<Result<{ files: GoogleDriveItem[]; path: Array<{ id: string; name: string }> }>> {
  return withErrorHandling(
    async () => {
      // Drive browse uses the admin's legacy Google token; it lives in the portal now (ADR-103 D4).
      if (globalBackend() === "playaos") {
        throw new ValidationError(
          `Browse Google Drive in the PlayaOS portal (${getPlayaosPortalUrl("/admin/drive")}) and paste the file link here.`,
        );
      }
      const { supabase, userId } = await requireAdminContext();

      if (folderId && !GOOGLE_DRIVE_ID_REGEX.test(folderId)) {
        throw new ValidationError("Invalid Google Drive folder id");
      }

      const connectedForDrive = await hasAllScopes(supabase, userId, GOOGLE_DRIVE_SCOPES);
      if (!connectedForDrive) {
        throw new ValidationError("Google Drive is not connected. Connect it from Admin Settings > Integrations.");
      }

      const accessToken = await getValidGoogleAccessToken(supabase, userId);
      const files = await listFiles(accessToken, folderId, searchQuery);
      const path = folderId ? await getFilePath(accessToken, folderId) : [];

      return {
        files: files.map((file) => ({
          id: file.id,
          name: file.name,
          mimeType: file.mimeType,
          modifiedTime: file.modifiedTime,
          webViewLink: file.webViewLink,
          isFolder: isFolder(file.mimeType),
        })),
        path,
      };
    },
    { action: "browseGoogleDrive" },
  );
}

export async function updateDocumentMetadata(
  id: string,
  data: z.input<typeof updateDocumentMetadataSchema>,
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const parsed = updateDocumentMetadataSchema.parse(data);
      const { documents } = await requirePlayaosAdmin();
      await documents.updateDocumentMetadata(id, parsed);
      invalidate.adminDocuments();
    },
    { action: "updateDocumentMetadata" },
  );
}

export async function getDocumentSections(documentId: string): Promise<Result<ContractSection[]>> {
  return withErrorHandling(
    async () => {
      const { documents } = await requirePlayaosAdmin();
      return documents.getDocumentSections(documentId);
    },
    { action: "getDocumentSections" },
  );
}

export async function saveDocumentSections(
  documentId: string,
  sections: z.input<typeof saveSectionsSchema>,
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const parsed = saveSectionsSchema.parse(sections);
      const { documents } = await requirePlayaosAdmin();
      await documents.saveDocumentSections(documentId, parsed);
      invalidate.adminDocuments();
    },
    { action: "saveDocumentSections" },
  );
}

export async function getRenderedContract(documentId: string): Promise<Result<{ html: string }>> {
  return withErrorHandling(
    async () => {
      const { documents } = await requirePlayaosAdmin();
      return documents.getRenderedContract(documentId);
    },
    { action: "getRenderedContract" },
  );
}

async function requireAdminContext() {
  const user = await requireAuth();
  const supabase = createServiceClient();
  await requireAdminProfile(supabase, user.id);
  return { supabase, userId: user.id };
}

export async function createDocumentUploadUrl(input: {
  fileName: string;
  contentType: string;
}): Promise<Result<{ uploadUrl: string; path: string }>> {
  return withErrorHandling(
    async () => {
      const parsed = z.object({ fileName: z.string().min(1), contentType: z.string().min(1) }).parse(input);
      const { documents } = await requirePlayaosAdmin();
      return documents.createUploadUrl(parsed);
    },
    { action: "createDocumentUploadUrl" },
  );
}
