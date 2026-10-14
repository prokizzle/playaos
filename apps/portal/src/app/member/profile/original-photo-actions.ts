"use server";

import { dbAdmin } from "@playa-os/db/client";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { createProfilePhotoUploadUrl, setProfilePhoto } from "@playa-os/portal-data/members/profile-photo";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { z } from "zod";

export async function createOriginalPhotoUpload(contentType: string) {
  return withErrorHandling(
    async () => {
      const { profileId } = await requireOrgContext();
      if (!z.enum(["image/jpeg", "image/png", "image/webp"]).safeParse(contentType).success) {
        throw new ValidationError("Allowed types: JPEG, PNG, WebP");
      }
      const result = await createProfilePhotoUploadUrl({ profileId, contentType, kind: "original" });
      if (!result.ok) {
        if (result.code === "validation") throw new ValidationError(result.error);
        throw new Error(result.error);
      }
      return result.value;
    },
    { action: "createOriginalPhotoUpload" },
  );
}

export async function saveOriginalPhoto(originalKey: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireOrgContext();
      if (!z.string().min(1).max(1024).safeParse(originalKey).success) {
        throw new ValidationError("Invalid original photo key");
      }
      const result = await setProfilePhoto({ db: dbAdmin, orgId, profileId, originalKey });
      if (!result.ok) {
        if (result.code === "validation") throw new ValidationError(result.error);
        if (result.code === "not_found") throw new NotFoundError(result.error);
        throw new Error(result.error);
      }
      invalidate.memberProfile();
      return { originalUrl: result.value.originalUrl };
    },
    { action: "saveOriginalPhoto" },
  );
}
