import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

/** TTL for `documents` bucket and signature artifact downloads (keep in sync across server actions and APIs). */
export const DOCUMENT_STORAGE_SIGNED_URL_TTL_SECONDS = 300;

export function createDocumentsBucketSignedUrl(
  supabase: SupabaseClient<Database>,
  filePath: string,
  options?: {
    /** Force a browser download (Content-Disposition: attachment) instead of inline view. */
    download?: boolean | string;
  },
) {
  const bucket = supabase.storage.from("documents");
  // Only forward the options arg when set, so inline-preview callers keep the
  // exact two-arg call shape (no stray `undefined` third argument).
  return options
    ? bucket.createSignedUrl(filePath, DOCUMENT_STORAGE_SIGNED_URL_TTL_SECONDS, options)
    : bucket.createSignedUrl(filePath, DOCUMENT_STORAGE_SIGNED_URL_TTL_SECONDS);
}

export type ActiveDocumentSignedUrlResult =
  | { ok: true; url: string }
  | { ok: false; kind: "not_found" }
  | { ok: false; kind: "lookup_error"; cause: unknown }
  | { ok: false; kind: "storage_error"; cause: unknown };

/**
 * Signed URL only when `filePath` matches an active document row for `year`.
 */
export async function getSignedUrlForActiveDocumentFile(
  supabase: SupabaseClient<Database>,
  filePath: string,
  year: number,
): Promise<ActiveDocumentSignedUrlResult> {
  const { data: docRow, error: docError } = await supabase
    .from("documents")
    .select("id")
    .eq("file_path", filePath)
    .eq("is_active", true)
    .eq("year", year)
    .limit(1)
    .maybeSingle();

  if (docError) {
    return { ok: false, kind: "lookup_error", cause: docError };
  }
  if (!docRow) {
    return { ok: false, kind: "not_found" };
  }

  const { data, error } = await createDocumentsBucketSignedUrl(supabase, filePath);
  if (error || !data?.signedUrl) {
    return { ok: false, kind: "storage_error", cause: error ?? new Error("Missing signed URL") };
  }

  return { ok: true, url: data.signedUrl };
}
