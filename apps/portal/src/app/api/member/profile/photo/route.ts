import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { deleteFile, extractStorageKey, getPublicUrl, uploadFile } from "@playa-os/portal-infra/storage/client";
import { and, eq } from "drizzle-orm";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
const BUCKET = "photos";

/**
 * POST /api/member/profile/photo
 * Uploads a profile photo for the authenticated member.
 * Accepts multipart/form-data with a "photo" field.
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

    if (!file || typeof file === "string" || file.size === 0) {
      return apiError("No file provided. Send a 'photo' field with multipart/form-data.", 400);
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return apiError(`Invalid file type '${file.type}'. Allowed: JPEG, PNG, WebP.`, 400);
    }

    if (file.size > MAX_FILE_SIZE) {
      return apiError("File size exceeds 5MB limit", 400);
    }

    // Derive extension from MIME type (more reliable than filename, especially from mobile)
    const mimeToExt: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
    const fileExt = mimeToExt[file.type] || "jpg";
    const key = `${user.id}.${fileExt}`;

    // Delete previous photo if it exists with a different key (e.g., user changed format jpg→webp)
    const profile = await dbAdmin.query.profiles.findFirst({
      columns: { profilePhotoPath: true },
      where: and(eq(profiles.id, user.id), eq(profiles.orgId, user.orgId)),
    });

    if (profile?.profilePhotoPath) {
      const oldKey = extractStorageKey(profile.profilePhotoPath, BUCKET);
      if (oldKey && oldKey !== key) {
        await deleteFile(BUCKET, oldKey).catch((err) => {
          logError(err, { action: "member/profile/photo", extra: { oldKey } });
        });
      }
    }

    // Upload directly to Supabase Storage
    await uploadFile(BUCKET, key, file, file.type);

    const publicUrl = getPublicUrl(BUCKET, key);

    // Update profile with the new photo URL
    await dbAdmin
      .update(profiles)
      .set({ profilePhotoPath: publicUrl })
      .where(and(eq(profiles.id, user.id), eq(profiles.orgId, user.orgId)));

    return apiSuccess({ avatarUrl: publicUrl });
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
    // Get current photo path to determine filename
    const profile = await dbAdmin.query.profiles.findFirst({
      columns: { profilePhotoPath: true },
      where: and(eq(profiles.id, user.id), eq(profiles.orgId, user.orgId)),
    });

    if (profile?.profilePhotoPath) {
      const key = extractStorageKey(profile.profilePhotoPath, BUCKET);

      if (key) {
        await deleteFile(BUCKET, key);
      } else {
        logError(new Error("Could not extract storage key from profile photo URL"), {
          action: "member/profile/photo/delete",
          extra: { profilePhotoPath: profile.profilePhotoPath },
        });
      }
    }

    // Clear the profile photo path
    await dbAdmin
      .update(profiles)
      .set({ profilePhotoPath: null })
      .where(and(eq(profiles.id, user.id), eq(profiles.orgId, user.orgId)));

    return apiSuccess({ success: true });
  } catch (err) {
    logError(err, { action: "member/profile/photo" });
    const message = err instanceof Error ? err.message : "Failed to delete photo";
    return apiError(message, 500);
  }
}
