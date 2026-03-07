import type { NextRequest } from "next/server";

import { and, eq } from "drizzle-orm";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";
import { deleteFile, getPresignedUploadUrl, getPublicUrl } from "@/lib/storage/client";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
const BUCKET = process.env.R2_BUCKET_PHOTOS ?? "";

/**
 * POST /api/member/profile/photo
 * Uploads a profile photo for the authenticated member.
 * Accepts multipart/form-data with a "photo" field.
 * Returns { avatarUrl } — the public URL of the uploaded photo.
 */
export async function POST(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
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

    // Get presigned upload URL and upload directly to R2
    const uploadUrl = await getPresignedUploadUrl(BUCKET, key, file.type);
    const arrayBuffer = await file.arrayBuffer();
    const uploadRes = await fetch(uploadUrl, {
      method: "PUT",
      body: arrayBuffer,
      headers: { "Content-Type": file.type },
    });

    if (!uploadRes.ok) {
      throw new Error(`R2 upload failed with status ${uploadRes.status}`);
    }

    const publicUrl = getPublicUrl(key);

    // Update profile with the new photo URL
    await db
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
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    // Get current photo path to determine filename
    const profile = await db.query.profiles.findFirst({
      columns: { profilePhotoPath: true },
      where: and(eq(profiles.id, user.id), eq(profiles.orgId, user.orgId)),
    });

    if (profile?.profilePhotoPath) {
      // Extract key from the public URL
      const publicUrlPrefix = process.env.R2_PUBLIC_URL ?? "";
      const key = publicUrlPrefix ? profile.profilePhotoPath.replace(`${publicUrlPrefix}/`, "") : null;

      if (key) {
        await deleteFile(BUCKET, key);
      }
    }

    // Clear the profile photo path
    await db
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
