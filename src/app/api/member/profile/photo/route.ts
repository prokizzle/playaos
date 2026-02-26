import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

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
    const fileName = `${user.id}.${fileExt}`;

    // Use service client for storage upload (RLS on storage may restrict user uploads)
    const serviceClient = createServiceClient();

    const { error: uploadError } = await serviceClient.storage.from("photos").upload(fileName, file, { upsert: true });

    if (uploadError) {
      throw uploadError;
    }

    const {
      data: { publicUrl },
    } = serviceClient.storage.from("photos").getPublicUrl(fileName);

    // Update profile with the new photo URL
    const { error: updateError } = await serviceClient
      .from("profiles")
      .update({ profile_photo_path: publicUrl })
      .eq("id", user.id);

    if (updateError) {
      throw updateError;
    }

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
    const serviceClient = createServiceClient();

    // Get current photo path to determine filename
    const { data: profile } = await serviceClient
      .from("profiles")
      .select("profile_photo_path")
      .eq("id", user.id)
      .single();

    if (profile?.profile_photo_path) {
      // Extract filename from the public URL
      const url = new URL(profile.profile_photo_path);
      const pathParts = url.pathname.split("/");
      const fileName = pathParts[pathParts.length - 1];

      if (fileName) {
        await serviceClient.storage.from("photos").remove([fileName]);
      }
    }

    // Clear the profile photo path
    const { error: updateError } = await serviceClient
      .from("profiles")
      .update({ profile_photo_path: null })
      .eq("id", user.id);

    if (updateError) {
      throw updateError;
    }

    return apiSuccess({ success: true });
  } catch (err) {
    logError(err, { action: "member/profile/photo" });
    const message = err instanceof Error ? err.message : "Failed to delete photo";
    return apiError(message, 500);
  }
}
