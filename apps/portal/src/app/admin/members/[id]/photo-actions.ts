"use server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireFullAdminContext } from "@playa-os/portal-auth/context";
import { createProfilePhotoUploadUrl, setProfilePhoto } from "@playa-os/portal-data/members/profile-photo";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

const memberIdSchema = z.string().uuid();
const contentTypeSchema = z.enum(["image/jpeg", "image/png", "image/webp"]);
const keySchema = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\.(jpg|png|webp)$/);

async function requireTarget(memberId: string, orgId: string) {
  const target = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, memberId), eq(profiles.orgId, orgId)),
    columns: { id: true },
  });
  if (!target) throw new NotFoundError("Member");
}

function throwPhotoError(code: string, message: string): never {
  if (code === "validation") throw new ValidationError(message);
  if (code === "not_found") throw new NotFoundError("Member");
  throw new Error(message);
}

export async function createAdminMemberPhotoUpload(
  memberId: string,
  contentType: string,
): Promise<Result<{ uploadUrl: string; key: string }>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFullAdminContext();
      if (!memberIdSchema.safeParse(memberId).success || !contentTypeSchema.safeParse(contentType).success)
        throw new ValidationError("Invalid member or photo type");
      await requireTarget(memberId, orgId);
      const result = await createProfilePhotoUploadUrl({ profileId: memberId, contentType });
      if (!result.ok) throwPhotoError(result.code, result.error);
      return { uploadUrl: result.value.uploadUrl, key: result.value.key };
    },
    { action: "createAdminMemberPhotoUpload" },
  );
}

export async function saveAdminMemberPhoto(memberId: string, key: string): Promise<Result<{ url: string }>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFullAdminContext();
      if (!memberIdSchema.safeParse(memberId).success || !keySchema.safeParse(key).success)
        throw new ValidationError("Invalid member or photo key");
      if (!key.startsWith(`${memberId}/`)) throw new ValidationError("Invalid photo key");
      await requireTarget(memberId, orgId);
      const result = await setProfilePhoto({ db: dbAdmin, orgId, profileId: memberId, key });
      if (!result.ok) throwPhotoError(result.code, result.error);
      invalidate.adminMemberDetail(memberId);
      invalidate.adminProfiles();
      invalidate.memberProfile();
      return { url: result.value.avatarUrl };
    },
    { action: "saveAdminMemberPhoto" },
  );
}
