import type { SupabaseClient, User } from "@supabase/supabase-js";

import type { getAuthenticatedUser } from "@/lib/api/auth";
import type { Database } from "@/types/database";

/** What `getAuthenticatedUser` resolves to. Route tests mock it with these builders. */
export type AuthResult = Awaited<ReturnType<typeof getAuthenticatedUser>>;

/** A complete Supabase `User`; routes only read `id` and `email`, the rest satisfies the type. */
export function testUser(overrides: Partial<User> = {}): User {
  return {
    id: "user-123",
    email: "member@example.com",
    aud: "authenticated",
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

/**
 * A failed lookup. Pass `""` to reach a route's `error || "Unauthorized"` fallback:
 * the real function always sets a message, so an empty one is the only typed way in.
 */
export function authFailure(error = "Invalid or expired token"): AuthResult {
  return { user: null, error };
}

/**
 * A signed-in request. `supabase` is usually a partial mock (`from`, `storage`, `rpc`…),
 * so it is cast once here instead of in every test.
 */
export function authSuccess(supabase: unknown, user: User = testUser()): AuthResult {
  return { user, supabase: supabase as SupabaseClient<Database>, error: null };
}
