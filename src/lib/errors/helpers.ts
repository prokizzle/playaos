import { cookies } from "next/headers";

import { createClient } from "@/lib/supabase/server";

import { ActionError, AuthError, NotFoundError } from "./errors";

const cookieDomain = process.env.NODE_ENV === "production" ? ".wafflecamp.com" : undefined;

/**
 * Get authenticated user or throw AuthError.
 * Replaces the repeated auth check pattern.
 * Clears stale cookies if refresh token is invalid (e.g., after domain migration).
 */
export async function requireAuth() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  // Clear stale cookies from old Supabase domain
  if (error?.code === "refresh_token_not_found" || error?.code === "bad_jwt") {
    const cookieStore = await cookies();
    for (const cookie of cookieStore.getAll()) {
      if (cookie.name.startsWith("sb-")) {
        try {
          cookieStore.set(cookie.name, "", { maxAge: 0, domain: cookieDomain, path: "/" });
        } catch {
          // May fail in Server Components (read-only cookies)
        }
      }
    }
  }

  if (!user) throw new AuthError();
  return user;
}

/**
 * Unwrap Supabase query result or throw appropriate error.
 * Handles the { data, error } pattern from Supabase.
 */
export function unwrap<T>(result: { data: T | null; error: { message: string } | null }, resourceName: string): T {
  if (result.error) {
    throw new ActionError(result.error.message, "DATABASE");
  }
  if (result.data === null) {
    throw new NotFoundError(resourceName);
  }
  return result.data;
}

/**
 * Unwrap Supabase mutation (insert/update/delete).
 * Only checks for error, doesn't require data.
 */
export function unwrapMutation(result: { error: { message: string } | null }): void {
  if (result.error) {
    throw new ActionError(result.error.message, "DATABASE");
  }
}
