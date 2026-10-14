import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { deleteProfilePhoto, setProfilePhoto } from "@playa-os/portal-data/members/profile-photo";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { deleteFile, uploadFile } from "@playa-os/portal-infra/storage/client";

import { randomUUID } from "node:crypto";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
const BUCKET = "photos";

/**
 * POST /api/member/profile/photo
 * Uploads a profile photo for the authenticated member.
 * Small-file compatibility route: multipart "photo" and optional "originalPhoto".
 * Keep the complete serialized request below 4 MB, including multipart overhead.
 * Storage object limits do not override Vercel's request-body limit. Larger photos
 * use /api/v1/members/me/photo/upload-url, direct PUT, then /api/v1/members/me/photo.
 * Returns { avatarUrl } — the public URL of the uploaded photo.
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const formData = await request.formData();
    const file = formData.get("photo");
    const original = formData.get("originalPhoto");

    if (!file || typeof file === "string" || file.size === 0) {
      return apiError("No file provided. Send a 'photo' field with multipart/form-data.", 400);
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return apiError(`Invalid file type '${file.type}'. Allowed: JPEG, PNG, WebP.`, 400);
    }

    if (file.size > MAX_FILE_SIZE) {
      return apiError("File size exceeds 5MB limit", 400);
    }

    if (
      original !== null &&
      (typeof original === "string" ||
        original.size === 0 ||
        !ALLOWED_TYPES.includes(original.type) ||
        original.size > 15 * 1024 * 1024)
    ) {
      return apiError("Original photo must be a JPEG, PNG, or WebP image up to 15MB", 400);
    }

    // Derive extension from MIME type (more reliable than filename, especially from mobile)
    const mimeToExt: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
    const fileExt = mimeToExt[file.type] || "jpg";
    // Unique key per upload (member folder) so a concurrent/retried upload can
    // never rewrite an object a committed profile path still points at.
    const key = `${user.id}/${randomUUID()}.${fileExt}`;
    const originalKey =
      original && typeof original !== "string"
        ? `${user.id}/original-${randomUUID()}.${mimeToExt[original.type]}`
        : undefined;

    // Upload the new object first, then point the profile at it. The write goes
    // through the shared implementation, which locks the profile row and removes
    // the previous object after the update commits.
    await uploadFile(BUCKET, key, file, file.type);

    if (originalKey && original && typeof original !== "string") {
      try {
        await uploadFile(BUCKET, originalKey, original, original.type);
      } catch (err) {
        await deleteFile(BUCKET, key).catch((cleanupError) =>
          logError(cleanupError, { action: "member/profile/photo.cleanup" }),
        );
        throw err;
      }
    }

    const result = await setProfilePhoto({
      db: dbAdmin,
      orgId: user.orgId,
      profileId: user.id,
      key,
      ...(originalKey ? { originalKey } : {}),
    });
    if (!result.ok) {
      // The just-uploaded object is never referenced; remove it best-effort.
      await deleteFile(BUCKET, key).catch((err) => {
        logError(err, { action: "member/profile/photo", extra: { key } });
      });
      if (originalKey)
        await deleteFile(BUCKET, originalKey).catch((err) => {
          logError(err, { action: "member/profile/photo", extra: { key: originalKey } });
        });
      const status = result.code === "not_found" ? 404 : result.code === "internal" ? 500 : 400;
      return apiError(result.error, status);
    }

    return apiSuccess({ avatarUrl: result.value.avatarUrl });
  } catch (err) {
    logError(err, { action: "member/profile/photo" });
    const message = err instanceof Error ? err.message : "Failed to upload photo";
    return apiError(message, 500);
  }
}

/**
 * DELETE /api/member/profile/photo
 * Removes the authenticated member's profile photo.
 */
export async function DELETE(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    // Shared implementation clears the column under a row lock and removes the
    // previous object (member-owned keys only) after the update commits.
    const result = await deleteProfilePhoto({ db: dbAdmin, orgId: user.orgId, profileId: user.id });
    if (!result.ok) {
      return apiError(result.error, result.code === "not_found" ? 404 : 500);
    }

    return apiSuccess({ success: true });
  } catch (err) {
    logError(err, { action: "member/profile/photo" });
    const message = err instanceof Error ? err.message : "Failed to delete photo";
    return apiError(message, 500);
  }
}
