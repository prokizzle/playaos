"use server";

import { requireAdminContext } from "@/lib/auth/clerk";
import { ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { getFile, getFilePath, listFiles } from "@/lib/google/drive";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";

/** Reject empty / whitespace-only ids before they reach the Google API. */
function parseId(value: string | undefined, name: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ValidationError(`${name} is required`);
  }
  return value.trim();
}

export async function listDriveFiles(folderId?: string, searchQuery?: string) {
  return withErrorHandling(
    async () => {
      // V2: admin gate. The previous requireAuth() resolved identity but
      // didn't enforce admin role; non-admins could call the action directly.
      const { userId } = await requireAdminContext();
      const accessToken = await getValidGoogleAccessToken(userId);
      return await listFiles(accessToken, folderId, searchQuery);
    },
    { action: "listDriveFiles" },
  );
}

export async function getDriveFile(fileId: string) {
  return withErrorHandling(
    async () => {
      const { userId } = await requireAdminContext();
      const validId = parseId(fileId, "fileId");
      const accessToken = await getValidGoogleAccessToken(userId);
      return await getFile(accessToken, validId);
    },
    { action: "getDriveFile" },
  );
}

export async function getDriveBreadcrumbs(folderId: string) {
  return withErrorHandling(
    async () => {
      const { userId } = await requireAdminContext();
      const validId = parseId(folderId, "folderId");
      const accessToken = await getValidGoogleAccessToken(userId);
      return await getFilePath(accessToken, validId);
    },
    { action: "getDriveBreadcrumbs" },
  );
}
