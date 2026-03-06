import { auth } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

import { ActionError, AuthError, NotFoundError } from "./errors";

/**
 * Get authenticated user or throw AuthError.
 * Returns profile data for backward compatibility (callers use user.id, user.email).
 */
export async function requireAuth() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) throw new AuthError();

  const profile = await db.query.profiles.findFirst({
    where: eq(profiles.clerkUserId, clerkUserId),
  });
  if (!profile) throw new AuthError("Profile not found");

  return {
    id: profile.id,
    email: profile.email,
    role: profile.role,
    clerkUserId,
  };
}

/**
 * Unwrap a query result that might be null/undefined.
 * For use with Drizzle queries.
 */
export function unwrapQuery<T>(result: T | undefined | null, resourceName: string): T {
  if (result === undefined || result === null) {
    throw new NotFoundError(resourceName);
  }
  return result;
}

// Keep unwrap and unwrapMutation temporarily for gradual migration.
// They handle the Supabase { data, error } pattern.
export function unwrap<T>(result: { data: T | null; error: { message: string } | null }, resourceName: string): T {
  if (result.error) {
    throw new ActionError(result.error.message, "DATABASE");
  }
  if (result.data === null) {
    throw new NotFoundError(resourceName);
  }
  return result.data;
}

export function unwrapMutation(result: { error: { message: string } | null }): void {
  if (result.error) {
    throw new ActionError(result.error.message, "DATABASE");
  }
}
