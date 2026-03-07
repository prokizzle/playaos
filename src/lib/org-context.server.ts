import { cache } from "react";

import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { resolveOrgFromHost } from "./org-context";

/**
 * Cached per-request org resolver for server components.
 * React cache() deduplicates the DB lookup within a single request.
 * Middleware sets the x-org-host header for org portals.
 */
export const getRequestOrg = cache(async () => {
  const headersList = await headers();
  const host = headersList.get("x-org-host");
  if (!host) return null;
  return resolveOrgFromHost(host);
});

/**
 * Like getRequestOrg but throws notFound() if org doesn't exist.
 * Use in portal layouts/pages.
 */
export async function requireRequestOrg() {
  const org = await getRequestOrg();
  if (!org) notFound();
  return org;
}
