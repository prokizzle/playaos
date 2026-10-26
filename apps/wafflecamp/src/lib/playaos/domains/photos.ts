import { ApiClientError, type PlayaOSClient } from "@playaos/api-client";

import { ActionError } from "@/lib/errors/errors";
import { logError } from "@/lib/errors/logger";

import { type PlayaosBackend, resolveBackend } from "../flag";
import { buildPhotoExportOperations, type PhotoExportOperations } from "./photo-exports";

export interface PhotosDomain extends PhotoExportOperations {
  selfOriginal(): Promise<{ url: string; fileName: string }>;
  uploadMobile(
    file: File,
    original: File | null,
    memberId: string,
  ): Promise<{ avatarUrl: string; originalUrl: string | null }>;
  delete(memberId: string): Promise<void>;
  download(memberId: string, actorId: string): Promise<{ photo: Blob; fileName: string }>;
  upload(formData: FormData, memberId: string, admin?: boolean): Promise<{ url: string; originalUrl?: string | null }>;
}

type PhotoContentType = "image/jpeg" | "image/png" | "image/webp";

function validatePhoto(file: File, original = false): PhotoContentType {
  if (file.type !== "image/jpeg" && file.type !== "image/png" && file.type !== "image/webp") {
    throw new ActionError(
      original ? "Original must be a JPEG, PNG, or WebP image" : "File must be a JPEG, PNG, or WebP image",
      "VALIDATION",
    );
  }
  if (file.size > (original ? 15 : 5) * 1024 * 1024) {
    throw new ActionError(original ? "Original must be less than 15MB" : "File must be less than 5MB", "VALIDATION");
  }
  return file.type;
}

export function buildPhotosDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("photos"),
): PhotosDomain {
  return {
    ...buildPhotoExportOperations(getClient, backend),
    async selfOriginal() {
      if (backend === "legacy")
        throw new ActionError("Original photo editing is unavailable. Please choose a new photo.", "NOT_FOUND");
      try {
        return await getClient().members.selfPhotoDownloadUrl();
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 404)
          throw new ActionError("No original photo is available. Please choose a new photo.", "NOT_FOUND");
        throw error;
      }
    },
    async uploadMobile(file, original, memberId) {
      if (backend === "legacy")
        return (await import("./photos-legacy-mobile")).uploadMobilePhoto(file, original, memberId);
      const data = new FormData();
      data.set("photo", file);
      if (original) data.set("originalPhoto", original);
      const result = await this.upload(data, memberId);
      return {
        avatarUrl: result.url.replace(/\?t=\d+$/, ""),
        originalUrl: original ? (result.originalUrl ?? null) : null,
      };
    },
    async delete(memberId) {
      if (backend === "legacy") return (await import("./photos-legacy-mobile")).deleteMobilePhoto(memberId);
      await getClient().members.deletePhoto();
    },
    async download(memberId, actorId) {
      if (backend === "legacy") {
        const legacy = await import("./photos-legacy");
        return legacy.downloadAdminPhoto(memberId, actorId);
      }
      const client = getClient();
      let target = await client.members.adminPhotoDownloadUrl(memberId);
      let response = await fetch(target.url, { cache: "no-store" });
      if (!response.ok) {
        target = await client.members.adminPhotoDownloadUrl(memberId, { original: false });
        response = await fetch(target.url, { cache: "no-store" });
      }
      if (!response.ok) throw new ActionError("Failed to download profile photo", "DATABASE");
      return { photo: await response.blob(), fileName: target.fileName };
    },
    async upload(formData, memberId, admin = false) {
      if (backend === "legacy") {
        const legacy = await import("./photos-legacy");
        return admin ? legacy.uploadLegacyAdminPhoto(formData, memberId) : legacy.uploadLegacyPhoto(formData, memberId);
      }
      const photo = formData.get("photo");
      if (!(photo instanceof File) || photo.size === 0) throw new ActionError("No file selected", "VALIDATION");
      const contentType = validatePhoto(photo);
      const originalRaw = formData.get("originalPhoto");
      const original = originalRaw instanceof File && originalRaw.size > 0 ? originalRaw : null;
      const originalContentType = original ? validatePhoto(original, true) : null;
      const client = getClient();
      async function uploadFile(file: File, type: PhotoContentType, kind: "avatar" | "original") {
        const target = admin
          ? await client.members.adminPhotoUploadUrl(memberId, { contentType: type, kind })
          : await client.members.createPhotoUploadUrl({ contentType: type, kind });
        const response = await fetch(target.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": type },
          body: file,
        });
        if (!response.ok) throw new ActionError("Failed to upload photo. Please try again.", "DATABASE");
        return target.key;
      }
      const key = await uploadFile(photo, contentType, "avatar");
      let originalKey: string | null | undefined;
      if (original && originalContentType) {
        try {
          originalKey = await uploadFile(original, originalContentType, "original");
        } catch (error) {
          originalKey = null;
          logError(error, {
            action: admin ? "adminUploadMemberPhoto.original" : "uploadPhoto.original",
            extra: { profileId: memberId },
          });
        }
      }
      const payload = { key, ...(originalKey !== undefined ? { originalKey } : {}) };
      const result = admin
        ? await client.members.adminSetPhoto(memberId, payload)
        : await client.members.setPhoto(payload);
      return {
        url: `${result.avatarUrl}?t=${Date.now()}`,
        ...(result.originalUrl !== undefined ? { originalUrl: result.originalUrl } : {}),
      };
    },
  };
}
