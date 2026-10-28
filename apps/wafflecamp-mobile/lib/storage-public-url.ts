import { supabaseUrl } from '@/lib/supabase';

/**
 * Keep stored storage public URLs reachable from the device runtime.
 * This mirrors the admin app behavior and rewrites any mismatched origin
 * to the configured Supabase project URL.
 */
export function normalizeStoragePublicUrl(
  publicUrl: string | null | undefined,
): string | undefined {
  const value = publicUrl?.trim();
  if (!value) {
    return undefined;
  }

  try {
    const expected = new URL(supabaseUrl);
    const current = new URL(value, expected);

    if (current.origin === expected.origin) {
      return current.toString();
    }

    return new URL(`${current.pathname}${current.search}${current.hash}`, expected).toString();
  } catch {
    return value;
  }
}
