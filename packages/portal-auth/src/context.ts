import { normalizeAdminRoles } from "@playa-os/auth";
import { dbAdmin } from "@playa-os/db/client";
import { statusCountsAgainstMemberCap } from "@playa-os/db/plan-limits";
import { organizations, profiles } from "@playa-os/db/schema/tenancy";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { isAdminRole } from "@playa-os/shared";
import { and, asc, eq, sql } from "drizzle-orm";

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

  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, ctx.profileId), eq(profiles.orgId, ctx.orgId)),
    columns: { adminRoles: true, isDeveloper: true, status: true },
  });

  if (!profile || !statusCountsAgainstMemberCap(profile.status ?? "")) {
    throw new ForbiddenError();
  }
  if (isAdminRole(ctx.role)) return ctx;

  const adminRoles = normalizeAdminRoles(profile.adminRoles);
  if (profile.isDeveloper === true || adminRoles.length > 0) return ctx;

  throw new ForbiddenError();
}

/**
 * Stricter than {@link requireAdminContext}: requires `role` admin|super_admin.
 *
 * Use for privilege-sensitive server actions (e.g. admin member directory mutations)
 * where scoped portal access (`role=member` + finance/scholarship `adminRoles`, or
 * `isDeveloper` alone) must not be enough. Matches waffles `requireAdminProfile`
 * (PLA-1057). Layout/portal access can stay on {@link requireAdminContext}; org-wide
 * hardening of every admin action is tracked separately (PLA-1070).
 */
export async function requireFullAdminContext() {
  const ctx = await requireAdminContext();
  if (!isAdminRole(ctx.role)) {
    throw new ForbiddenError();
  }
  return ctx;
}

/**
 * Default org for public/unauthenticated routes (e.g. email logging fallback).
 */
export async function getDefaultOrgId(): Promise<string> {
  if (process.env.DEFAULT_ORG_ID) return process.env.DEFAULT_ORG_ID;

  const orgs = await dbAdmin.query.organizations.findMany({
    columns: { id: true },
    orderBy: [sql`${organizations.createdAt} asc nulls last`, asc(organizations.id)],
    limit: 2,
  });
  if (orgs.length > 1) throw new Error("DEFAULT_ORG_ID is required when multiple organizations exist");
  const org = orgs[0];
  if (!org) throw new Error("No organization found — run seed first");
  return org.id;
}
