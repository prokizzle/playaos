import { auth } from "@clerk/nextjs/server";
import { db } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { eq } from "drizzle-orm";

import { AuthError, NotFoundError } from "./errors";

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
