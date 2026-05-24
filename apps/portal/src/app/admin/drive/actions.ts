"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getFile, getFilePath, listFiles } from "@playa-os/portal-data/google/drive";
import { getValidGoogleAccessToken } from "@playa-os/portal-data/google/tokens";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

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
      // V2: admin gate before any Google API call. requireAdminContext
      // already resolves the auth identity used to look up the OAuth token.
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
