import { getPhotoExportFilename, getPhotoStoragePath } from "@/lib/admin/member-photo-export";
import { ActionError, NotFoundError } from "@/lib/errors/errors";
import { unwrapMutation } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import { getProfileById as queryProfileById } from "@/lib/queries";
import { requireAdminProfile } from "@/lib/queries/profiles";
import { createServiceClient } from "@/lib/supabase/server";
import { normalizeStoragePublicUrl } from "@/lib/supabase/storage";

const ALLOWED_PHOTO_MIME_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const MAX_CROPPED_PHOTO_SIZE = 5 * 1024 * 1024;
const MAX_ORIGINAL_PHOTO_SIZE = 15 * 1024 * 1024;

export async function uploadLegacyPhoto(formData: FormData, memberId: string): Promise<{ url: string }> {
  const user = { id: memberId };

  const file = formData.get("photo") as File;
  if (!file || file.size === 0) {
    throw new ActionError("No file selected", "VALIDATION");
  }

  if (!ALLOWED_PHOTO_MIME_TYPES[file.type]) {
    throw new ActionError("File must be a JPEG, PNG, or WebP image", "VALIDATION");
  }

  if (file.size > MAX_CROPPED_PHOTO_SIZE) {
    throw new ActionError("File must be less than 5MB", "VALIDATION");
  }

  // Optional pre-crop original — stored at <uid>/original.<ext>. Used by the
  // admin photo export so printed directories can use higher-resolution images.
  const originalRaw = formData.get("originalPhoto");
  let originalFile: File | null = null;
  if (originalRaw && originalRaw instanceof File && originalRaw.size > 0) {
    if (!ALLOWED_PHOTO_MIME_TYPES[originalRaw.type]) {
      throw new ActionError("Original must be a JPEG, PNG, or WebP image", "VALIDATION");
    }
    if (originalRaw.size > MAX_ORIGINAL_PHOTO_SIZE) {
      throw new ActionError("Original must be less than 15MB", "VALIDATION");
    }
    originalFile = originalRaw;
  }

  const fileExt = ALLOWED_PHOTO_MIME_TYPES[file.type];
  const fileName = `${user.id}.${fileExt}`;

  // Use service client for storage upload (RLS on storage can restrict user uploads)
  const serviceClient = createServiceClient();

  const { error: uploadError } = await serviceClient.storage.from("photos").upload(fileName, file, { upsert: true });

  if (uploadError) {
    throw new ActionError("Failed to upload photo. Please try again.", "DATABASE");
  }

  const {
    data: { publicUrl },
  } = serviceClient.storage.from("photos").getPublicUrl(fileName);
  const normalizedPublicUrl = normalizeStoragePublicUrl(publicUrl);

  let normalizedOriginalUrl: string | null = null;
  let originalUploadAttempted = false;
  if (originalFile) {
    originalUploadAttempted = true;
    const originalExt = ALLOWED_PHOTO_MIME_TYPES[originalFile.type];
    const originalName = `${user.id}/original.${originalExt}`;
    const { error: originalUploadError } = await serviceClient.storage
      .from("photos")
      .upload(originalName, originalFile, { upsert: true });
    if (originalUploadError) {
      // Original is best-effort — log and continue. The cropped avatar already saved.
      logError(originalUploadError, { action: "uploadPhoto.original", extra: { userId: user.id } });
    } else {
      const {
        data: { publicUrl: originalPublicUrl },
      } = serviceClient.storage.from("photos").getPublicUrl(originalName);
      normalizedOriginalUrl = normalizeStoragePublicUrl(originalPublicUrl);
    }
  }

  // Mirror the API route's behavior: when the user submitted an original
  // whose upload failed, clear any stale `profile_photo_original_path` so
  // the admin export can't serve a previous-upload original that no longer
  // corresponds to the new cropped avatar.
  const profileUpdate: { profile_photo_path: string; profile_photo_original_path?: string | null } = {
    profile_photo_path: normalizedPublicUrl,
  };
  if (normalizedOriginalUrl) {
    profileUpdate.profile_photo_original_path = normalizedOriginalUrl;
  } else if (originalUploadAttempted) {
    profileUpdate.profile_photo_original_path = null;
  }

  // Use service client for profile update too — regular client may not have RLS permission for this column
  const { error: profileError } = await serviceClient.from("profiles").update(profileUpdate).eq("id", user.id);

  if (profileError) {
    throw new ActionError("Photo was uploaded but failed to save to your profile. Please try again.", "DATABASE");
  }

  // Append cache-busting param — filename is deterministic ({userId}.{ext}),
  // so the URL doesn't change on re-upload and browsers serve stale cached images.
  const cacheBustedUrl = `${normalizedPublicUrl}?t=${Date.now()}`;
  return { url: cacheBustedUrl };
}

export async function uploadLegacyAdminPhoto(formData: FormData, profileId: string): Promise<{ url: string }> {
  const supabase = createServiceClient();

  const { data: profile } = await queryProfileById(supabase, profileId, "id");
  if (!profile) {
    throw new NotFoundError("Profile");
  }

  const fileRaw = formData.get("photo");
  if (!(fileRaw instanceof File) || fileRaw.size === 0) {
    throw new ActionError("No file selected", "VALIDATION");
  }
  const file = fileRaw;
  if (!ALLOWED_PHOTO_MIME_TYPES[file.type]) {
    throw new ActionError("File must be a JPEG, PNG, or WebP image", "VALIDATION");
  }
  if (file.size > MAX_CROPPED_PHOTO_SIZE) {
    throw new ActionError("File must be less than 5MB", "VALIDATION");
  }

  const originalRaw = formData.get("originalPhoto");
  let originalFile: File | null = null;
  if (originalRaw && originalRaw instanceof File && originalRaw.size > 0) {
    if (!ALLOWED_PHOTO_MIME_TYPES[originalRaw.type]) {
      throw new ActionError("Original must be a JPEG, PNG, or WebP image", "VALIDATION");
    }
    if (originalRaw.size > MAX_ORIGINAL_PHOTO_SIZE) {
      throw new ActionError("Original must be less than 15MB", "VALIDATION");
    }
    originalFile = originalRaw;
  }

  const fileExt = ALLOWED_PHOTO_MIME_TYPES[file.type];
  const fileName = `${profileId}.${fileExt}`;

  const { error: uploadError } = await supabase.storage.from("photos").upload(fileName, file, { upsert: true });
  if (uploadError) {
    throw new ActionError("Failed to upload photo. Please try again.", "DATABASE");
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from("photos").getPublicUrl(fileName);
  const normalizedPublicUrl = normalizeStoragePublicUrl(publicUrl);

  let normalizedOriginalUrl: string | null = null;
  let originalUploadAttempted = false;
  if (originalFile) {
    originalUploadAttempted = true;
    const originalExt = ALLOWED_PHOTO_MIME_TYPES[originalFile.type];
    const originalName = `${profileId}/original.${originalExt}`;
    const { error: originalUploadError } = await supabase.storage
      .from("photos")
      .upload(originalName, originalFile, { upsert: true });
    if (originalUploadError) {
      logError(originalUploadError, { action: "adminUploadMemberPhoto.original", extra: { profileId } });
    } else {
      const {
        data: { publicUrl: originalPublicUrl },
      } = supabase.storage.from("photos").getPublicUrl(originalName);
      normalizedOriginalUrl = normalizeStoragePublicUrl(originalPublicUrl);
    }
  }

  const profileUpdate: { profile_photo_path: string; profile_photo_original_path?: string | null } = {
    profile_photo_path: normalizedPublicUrl,
  };
  if (normalizedOriginalUrl) {
    profileUpdate.profile_photo_original_path = normalizedOriginalUrl;
  } else if (originalUploadAttempted) {
    profileUpdate.profile_photo_original_path = null;
  }

  unwrapMutation(await supabase.from("profiles").update(profileUpdate).eq("id", profileId));

  return { url: `${normalizedPublicUrl}?t=${Date.now()}` };
}

export async function downloadAdminPhoto(
  memberId: string,
  actorId: string,
): Promise<{ photo: Blob; fileName: string }> {
  await requireAdminProfile(createServiceClient(), actorId);
  const serviceClient = createServiceClient();
  const { data: member, error: memberError } = await serviceClient
    .from("profiles")
    .select("id, name, email, profile_photo_path, profile_photo_original_path")
    .eq("id", memberId)
    .neq("is_test_account", true)
    .maybeSingle();

  if (memberError) throw memberError;
  if (!member) throw new ActionError("Member not found", "NOT_FOUND");

  const croppedPath = getPhotoStoragePath(member.profile_photo_path);
  const originalPath = getPhotoStoragePath(member.profile_photo_original_path);
  const exportStoragePath = originalPath ?? croppedPath;
  if (!exportStoragePath) throw new ActionError("Member has no uploaded profile photo", "NOT_FOUND");

  // Prefer the original, but fall back to the cropped path when the original
  // object is missing from storage (e.g., deleted manually or upload failed
  // silently before this PR's atomic update guard landed). Track which path
  // actually produced the bytes so the export filename's extension matches.
  let downloadedPath = exportStoragePath;
  let { data: photo, error: photoError } = await serviceClient.storage.from("photos").download(exportStoragePath);
  if ((photoError || !photo) && croppedPath && croppedPath !== exportStoragePath) {
    logError(photoError ?? new Error("photo data was empty"), {
      action: "admin/members/photos/download/original-missing",
      extra: { memberId: member.id, exportStoragePath },
    });
    ({ data: photo, error: photoError } = await serviceClient.storage.from("photos").download(croppedPath));
    downloadedPath = croppedPath;
  }
  if (photoError || !photo) {
    if (photoError) logError(photoError, { action: "admin/members/photos/download", extra: { memberId: member.id } });
    throw new ActionError("Failed to download profile photo", "DATABASE");
  }

  const filename = getPhotoExportFilename({ ...member, storagePath: croppedPath, exportStoragePath: downloadedPath });

  return { photo, fileName: filename };
}
