import { auth } from "@clerk/nextjs/server";

import { db } from "@/lib/drizzle";
import { AuthError } from "@/lib/errors/errors";

import { requirePortalAuth } from "./portal";

/**
 * Get authenticated user's Clerk IDs or throw.
 * Lightweight — no DB queries.
 */
export async function requireClerkAuth() {
  const { userId, orgId } = await auth();
  if (!userId) throw new AuthError();
  // orgId is no longer required — portal uses hostname resolution
  return { clerkUserId: userId, clerkOrgId: orgId ?? "" };
}

/**
 * Get authenticated user's internal DB IDs.
 * Delegates to requirePortalAuth() which resolves org from hostname.
 */
export async function requireOrgContext() {
  return requirePortalAuth();
}

/**
 * Get the default organization ID for public/unauthenticated routes.
 * In single-tenant mode, returns the first (and only) org.
 * Throws if no organization exists.
 */
export async function getDefaultOrgId(): Promise<string> {
  const org = await db.query.organizations.findFirst();
  if (!org) throw new Error("No organization found — run seed first");
  return org.id;
}
