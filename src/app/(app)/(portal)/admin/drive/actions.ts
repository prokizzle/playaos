"use server";

import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { getFile, getFilePath, listFiles } from "@/lib/google/drive";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";

export async function listDriveFiles(folderId?: string, searchQuery?: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const accessToken = await getValidGoogleAccessToken(user.id);
      return await listFiles(accessToken, folderId, searchQuery);
    },
    { action: "listDriveFiles" },
  );
}

export async function getDriveFile(fileId: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const accessToken = await getValidGoogleAccessToken(user.id);
      return await getFile(accessToken, fileId);
    },
    { action: "getDriveFile" },
  );
}

export async function getDriveBreadcrumbs(folderId: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const accessToken = await getValidGoogleAccessToken(user.id);
      return await getFilePath(accessToken, folderId);
    },
    { action: "getDriveBreadcrumbs" },
  );
}
