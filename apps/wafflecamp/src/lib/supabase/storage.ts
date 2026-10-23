import { getSupabaseProjectUrl } from "./env";

/**
 * Ensure storage public URLs use the browser-reachable Supabase project origin.
 * Service-role clients may be initialized with internal SUPABASE_URL values in
 * local/containerized environments, which can produce non-public URLs.
 */
export function normalizeStoragePublicUrl(publicUrl: string): string {
  const projectUrl = getSupabaseProjectUrl();
  if (!projectUrl) {
    return publicUrl;
  }

  try {
    const current = new URL(publicUrl);
    const expected = new URL(projectUrl);

    if (current.origin === expected.origin) {
      return publicUrl;
    }

    return new URL(`${current.pathname}${current.search}${current.hash}`, expected).toString();
  } catch {
    return publicUrl;
  }
}
