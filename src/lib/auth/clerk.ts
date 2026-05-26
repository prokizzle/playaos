import { normalizeAdminRoles } from "@playa-os/auth";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { asc, eq, sql } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { organizations, profiles } from "@/lib/drizzle/schema/schema";

import { requirePortalAuth } from "./portal";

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

  // Allowlist guard: legacy `['']` defaults and arbitrary junk strings must
  // not count as admin portal access.
  const adminRoles = normalizeAdminRoles(profile?.adminRoles);
  if (profile?.isDeveloper === true || adminRoles.length > 0) return ctx;

  throw new ForbiddenError();
}

/**
 * Default org for legacy public/unauthenticated routes.
 * Multi-org deployments must set DEFAULT_ORG_ID instead of relying on a DB fallback.
 */
export async function getDefaultOrgId(): Promise<string> {
  if (process.env.DEFAULT_ORG_ID) return process.env.DEFAULT_ORG_ID;

  const orgs = await db.query.organizations.findMany({
    columns: { id: true },
    orderBy: [sql`${organizations.createdAt} asc nulls last`, asc(organizations.id)],
    limit: 2,
  });
  if (orgs.length > 1) throw new Error("DEFAULT_ORG_ID is required when multiple organizations exist");
  const org = orgs[0];
  if (!org) throw new Error("No organization found — run seed first");
  return org.id;
}
