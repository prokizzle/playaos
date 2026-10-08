import { createServerSupabaseClient } from "@playa-os/portal-infra/supabase/server";

import { applyImageTransform } from "./image-transform";

export type { ImageTransformOptions } from "./image-transform";
export { AVATAR_TRANSFORM_PX, applyImageTransform, avatarImageUrl } from "./image-transform";
export { extractStorageKey } from "./storage-key";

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

export interface StorageListEntry {
  name: string;
  /** `null` when the entry is a folder placeholder; set for a real object. */
  id: string | null;
  /** ISO timestamp of the last write, when known (null for folders / unknown). */
  updatedAt: string | null;
}

/**
 * List one page of objects and folder placeholders under `prefix`.
 * Supabase Storage lists per prefix; callers paginate with `offset`.
 */
export async function listFiles(
  bucket: string,
  prefix = "",
  options?: { limit?: number; offset?: number },
): Promise<StorageListEntry[]> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.storage.from(bucket).list(prefix, {
    limit: options?.limit ?? 1000,
    offset: options?.offset ?? 0,
  });

  if (error) {
    throw new Error(`Storage list failed: ${error.message}`);
  }

  return (data ?? []).map((entry) => ({
    name: entry.name,
    id: entry.id ?? null,
    updatedAt: entry.updated_at ?? entry.created_at ?? null,
  }));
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
export async function getSignedDownloadUrl(
  bucket: string,
  path: string,
  expiresIn = 3600,
  options?: { download?: boolean | string },
): Promise<string> {
  const supabase = createServerSupabaseClient();
  const storage = supabase.storage.from(bucket);
  const { data, error } = options
    ? await storage.createSignedUrl(path, expiresIn, options)
    : await storage.createSignedUrl(path, expiresIn);

  if (error) {
    throw new Error(`Signed URL creation failed: ${error.message}`);
  }

  return data.signedUrl;
}

/**
 * Get a public URL with image transforms applied (resize, crop, format).
 * Requires Supabase Pro tier for on-the-fly transforms (PLA-333).
 * Prefer `applyImageTransform` / `avatarImageUrl` when you already have a public URL.
 */
export function getTransformedUrl(
  bucket: string,
  path: string,
  options: {
    width?: number;
    height?: number;
    resize?: "cover" | "contain" | "fill";
    format?: "origin" | "webp";
    quality?: number;
  },
): string {
  const supabase = createServerSupabaseClient();
  // SDK types only list format: "origin"; runtime accepts webp (Supabase imgproxy).
  const { data } = supabase.storage.from(bucket).getPublicUrl(path, {
    transform: {
      width: options.width,
      height: options.height,
      resize: options.resize,
    },
  });
  // Layer format/quality (and ensure render path) via applyImageTransform.
  return applyImageTransform(data.publicUrl, options);
}

/**
 * Create a signed upload URL for client-side direct uploads.
 * Returns a URL + token that the client can PUT to.
 */
export async function createSignedUploadUrl(
  bucket: string,
  path: string,
  options?: { upsert: boolean },
): Promise<{ signedUrl: string; path: string; token: string }> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.storage.from(bucket).createSignedUploadUrl(path, options);

  if (error) {
    throw new Error(`Signed upload URL creation failed: ${error.message}`);
  }

  return data;
}
