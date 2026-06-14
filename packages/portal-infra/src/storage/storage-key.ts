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
