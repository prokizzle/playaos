import { createServerSupabaseClient } from "@playa-os/portal-infra/supabase/server";

/** Extract the storage key from a Supabase Storage public URL. */
export function extractStorageKey(publicUrl: string, bucket: string): string | null {
  try {
    const url = new URL(publicUrl);
    const prefix = `/storage/v1/object/public/${bucket}/`;
    const idx = url.pathname.indexOf(prefix);
    if (idx === -1) return null;
    return url.pathname.slice(idx + prefix.length);
  } catch {
    return null;
  }
}

/**
 * Upload a file to Supabase Storage.
 * Uses upsert to overwrite existing files at the same path.
 */
export async function uploadFile(
  bucket: string,
  path: string,
  file: File | ArrayBuffer | Buffer,
  contentType: string,
): Promise<{ path: string }> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.storage.from(bucket).upload(path, file, {
    contentType,
    upsert: true,
  });

  if (error) {
    throw new Error(`Storage upload failed: ${error.message}`);
  }

  return { path: data.path };
}

/**
 * Delete a file from Supabase Storage.
 */
export async function deleteFile(bucket: string, path: string): Promise<void> {
  const supabase = createServerSupabaseClient();
  const { error } = await supabase.storage.from(bucket).remove([path]);

  if (error) {
    throw new Error(`Storage delete failed: ${error.message}`);
  }
}

/**
 * Get the public URL for a file in a public bucket.
 */
export function getPublicUrl(bucket: string, path: string): string {
  const supabase = createServerSupabaseClient();
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  if (!data.publicUrl) {
    throw new Error(`Failed to generate public URL for ${bucket}/${path}`);
  }
  return data.publicUrl;
}

/**
 * Get a signed download URL for a file in a private bucket.
 */
export async function getSignedDownloadUrl(bucket: string, path: string, expiresIn = 3600): Promise<string> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresIn);

  if (error) {
    throw new Error(`Signed URL creation failed: ${error.message}`);
  }

  return data.signedUrl;
}

/**
 * Get a public URL with image transforms applied (resize, crop).
 * Requires Supabase Pro tier for on-the-fly transforms.
 */
export function getTransformedUrl(bucket: string, path: string, options: { width?: number; height?: number }): string {
  const supabase = createServerSupabaseClient();
  return supabase.storage.from(bucket).getPublicUrl(path, { transform: options }).data.publicUrl;
}

/**
 * Create a signed upload URL for client-side direct uploads.
 * Returns a URL + token that the client can PUT to.
 */
export async function createSignedUploadUrl(
  bucket: string,
  path: string,
): Promise<{ signedUrl: string; path: string; token: string }> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.storage.from(bucket).createSignedUploadUrl(path);

  if (error) {
    throw new Error(`Signed upload URL creation failed: ${error.message}`);
  }

  return data;
}
