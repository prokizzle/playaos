import { createClient } from "@supabase/supabase-js";

function getSupabaseClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error("One of SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL, and SUPABASE_SERVICE_ROLE_KEY, must be set");
  }

  return createClient(url, key, { auth: { persistSession: false } });
}

/**
 * Create a signed upload URL. Note: _contentType and _expiresIn are accepted
 * for API compatibility but ignored by Supabase Storage signed uploads.
 */
export async function getPresignedUploadUrl(key: string, _contentType: string, _expiresIn = 300): Promise<string> {
  const supabase = getSupabaseClient();
  const bucket = process.env.STORAGE_BUCKET || "documents";
  const { data, error } = await supabase.storage.from(bucket).createSignedUploadUrl(key);

  if (error) throw new Error(`Signed upload URL failed: ${error.message}`);
  return data.signedUrl;
}

export async function getPresignedDownloadUrl(key: string, expiresIn = 3600): Promise<string> {
  const supabase = getSupabaseClient();
  const bucket = process.env.STORAGE_BUCKET || "documents";
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(key, expiresIn);

  if (error) throw new Error(`Signed download URL failed: ${error.message}`);
  return data.signedUrl;
}

/**
 * Batch-sign download URLs in a single Storage call — for lists (e.g. browse-card
 * thumbnails) where signing each path separately would be N round-trips. Returns
 * a `path -> signedUrl` map; paths that fail to sign are omitted (best-effort).
 */
export async function getPresignedDownloadUrls(keys: string[], expiresIn = 3600): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (keys.length === 0) return out;

  const supabase = getSupabaseClient();
  const bucket = process.env.STORAGE_BUCKET || "documents";
  const { data, error } = await supabase.storage.from(bucket).createSignedUrls(keys, expiresIn);

  if (error) throw new Error(`Signed download URLs failed: ${error.message}`);
  for (const item of data ?? []) {
    if (item.path && item.signedUrl && !item.error) out.set(item.path, item.signedUrl);
  }
  return out;
}

export async function deleteFile(key: string): Promise<void> {
  const supabase = getSupabaseClient();
  const bucket = process.env.STORAGE_BUCKET || "documents";
  const { error } = await supabase.storage.from(bucket).remove([key]);

  if (error) throw new Error(`Storage delete failed: ${error.message}`);
}

export function getPublicUrl(key: string): string {
  const supabase = getSupabaseClient();
  const bucket = process.env.STORAGE_BUCKET || "photos";
  return supabase.storage.from(bucket).getPublicUrl(key).data.publicUrl;
}
