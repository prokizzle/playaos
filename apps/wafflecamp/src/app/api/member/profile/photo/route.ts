import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { getPlayaos } from "@/lib/playaos/client";
import { globalBackend } from "@/lib/playaos/flag";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
const MAX_ORIGINAL_SIZE = 15 * 1024 * 1024; // 15MB — original is uncropped
/**
 * POST /api/member/profile/photo
 * Uploads a profile photo for the authenticated member.
 * Accepts multipart/form-data with a "photo" field.
 * Returns { avatarUrl } — the public URL of the uploaded photo.
 */
export async function POST(request: NextRequest) {
  const playaosAuth =
    globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false, false, "account") : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);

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

    // Optional pre-crop original. Stored at <uid>/original.<ext> so high-res
    // exports can fall back to it.
    const original = formData.get("originalPhoto");
    let originalFile: File | null = null;
    if (original && typeof original !== "string" && original.size > 0) {
      if (!ALLOWED_TYPES.includes(original.type)) {
        return apiError(`Invalid original file type '${original.type}'. Allowed: JPEG, PNG, WebP.`, 400);
      }
      if (original.size > MAX_ORIGINAL_SIZE) {
        return apiError("Original file size exceeds 15MB limit", 400);
      }
      originalFile = original;
    }

    const domains = playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "");
    return apiSuccess(await domains.photos.uploadMobile(file, originalFile, user.id));
  } catch (err) {
    if (err instanceof ApiClientError) return apiError(err.message, err.status, err);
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
  const playaosAuth =
    globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false, false, "account") : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const domains = playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "");
    await domains.photos.delete(user.id);
    return apiSuccess({ success: true });
  } catch (err) {
    if (err instanceof ApiClientError) return apiError(err.message, err.status, err);
    logError(err, { action: "member/profile/photo" });
    const message = err instanceof Error ? err.message : "Failed to delete photo";
    return apiError(message, 500);
  }
}
