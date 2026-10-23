import { getPhotoStoragePath } from "@/lib/admin/member-photo-export";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";
import { normalizeStoragePublicUrl } from "@/lib/supabase/storage";

const MIME_TO_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export async function uploadMobilePhoto(file: File, originalFile: File | null, memberId: string) {
  const fileExt = MIME_TO_EXT[file.type] || "jpg";
  const fileName = `${memberId}.${fileExt}`;

  // Use service client for storage upload (RLS on storage may restrict user uploads)
  const serviceClient = createServiceClient();

  const { error: uploadError } = await serviceClient.storage.from("photos").upload(fileName, file, { upsert: true });

  if (uploadError) {
    throw uploadError;
  }

  const {
    data: { publicUrl },
  } = serviceClient.storage.from("photos").getPublicUrl(fileName);
  const normalizedPublicUrl = normalizeStoragePublicUrl(publicUrl);

  let normalizedOriginalUrl: string | null = null;
  let originalUploadAttempted = false;
  if (originalFile) {
    originalUploadAttempted = true;
    const originalExt = MIME_TO_EXT[originalFile.type] || "jpg";
    const originalName = `${memberId}/original.${originalExt}`;
    const { error: originalUploadError } = await serviceClient.storage
      .from("photos")
      .upload(originalName, originalFile, { upsert: true });
    if (originalUploadError) {
      // Original is best-effort — log and continue. Cropped avatar already uploaded.
      logError(originalUploadError, { action: "member/profile/photo/original", extra: { userId: memberId } });
    } else {
      const {
        data: { publicUrl: originalPublicUrl },
      } = serviceClient.storage.from("photos").getPublicUrl(originalName);
      normalizedOriginalUrl = normalizeStoragePublicUrl(originalPublicUrl);
    }
  }

  // Update profile with the new photo URL(s). When the user submitted an
  // original but its upload failed, clear any stale `profile_photo_original_path`
  // so admin exports don't serve an outdated original from a previous upload.
  const profileUpdate: { profile_photo_path: string; profile_photo_original_path?: string | null } = {
    profile_photo_path: normalizedPublicUrl,
  };
  if (normalizedOriginalUrl) {
    profileUpdate.profile_photo_original_path = normalizedOriginalUrl;
  } else if (originalUploadAttempted) {
    profileUpdate.profile_photo_original_path = null;
  }

  const { error: updateError } = await serviceClient.from("profiles").update(profileUpdate).eq("id", memberId);

  if (updateError) {
    throw updateError;
  }

  return { avatarUrl: normalizedPublicUrl, originalUrl: normalizedOriginalUrl };
}
export async function deleteMobilePhoto(memberId: string) {
  const serviceClient = createServiceClient();

  // Get current photo paths to determine storage filenames
  const { data: profile, error: profileError } = await serviceClient
    .from("profiles")
    .select("profile_photo_path, profile_photo_original_path")
    .eq("id", memberId)
    .single();

  if (profileError) {
    throw profileError;
  }

  // Both columns can hold either a public URL or a bucket-relative path.
  // Reuse the shared parser so DELETE behaves consistently with admin
  // download/export paths (including the `..` traversal guard).
  const toRemove = Array.from(
    new Set(
      [profile?.profile_photo_path, profile?.profile_photo_original_path]
        .map((value) => getPhotoStoragePath(value ?? null))
        .filter((value): value is string => Boolean(value)),
    ),
  );

  if (toRemove.length > 0) {
    const { error: removeError } = await serviceClient.storage.from("photos").remove(toRemove);
    if (removeError) {
      // Storage cleanup failures shouldn't block clearing the DB pointers,
      // but they need surfacing so we can reconcile orphaned objects.
      logError(removeError, { action: "member/profile/photo/remove", extra: { userId: memberId, toRemove } });
    }
  }

  // Clear both photo paths
  const { error: updateError } = await serviceClient
    .from("profiles")
    .update({ profile_photo_path: null, profile_photo_original_path: null })
    .eq("id", memberId);

  if (updateError) {
    throw updateError;
  }
}
