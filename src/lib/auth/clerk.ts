import { auth } from "@clerk/nextjs/server";
import { AuthError, ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

import { requirePortalAuth } from "./portal";

const KNOWN_ADMIN_ROLES = new Set(["finance", "operations", "membership", "scholarship"]);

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
 * Like requireOrgContext but also verifies admin-level access.
 * Matches the admin layout access model: admin/super_admin role,
 * any adminRoles (e.g. finance-only), or isDeveloper flag.
 */
export async function requireAdminContext() {
  const ctx = await requirePortalAuth();

  if (ctx.role === "admin" || ctx.role === "super_admin") return ctx;

  const profile = await db.query.profiles.findFirst({
    where: eq(profiles.id, ctx.profileId),
    columns: { adminRoles: true, isDeveloper: true },
  });

  // Allowlist guard — only recognized admin sub-roles count toward admin
  // access. The legacy `['']` default + arbitrary write paths (admin UI
  // misconfig, direct DB) could otherwise insert junk strings that would
  // satisfy `length > 0` and grant admin context.
  const adminRoles = ((profile?.adminRoles as string[] | null) ?? [])
    .map((r) => r.trim())
    .filter((r) => KNOWN_ADMIN_ROLES.has(r));
  if (profile?.isDeveloper === true || adminRoles.length > 0) return ctx;

  throw new ForbiddenError();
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
