import { db } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { eq } from "drizzle-orm";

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

  // Filter empty strings — legacy rows may have stored `'{""}'::text[]` as
  // the default, which would otherwise grant admin access to non-admins via
  // the `adminRoles.length > 0` branch below. Matches root admin layout.
  const adminRoles = ((profile?.adminRoles as string[] | null) ?? []).filter((r) => r.length > 0);
  if (profile?.isDeveloper === true || adminRoles.length > 0) return ctx;

  throw new ForbiddenError();
}
