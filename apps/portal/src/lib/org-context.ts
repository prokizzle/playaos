import { headers } from "next/headers";

/**
 * Resolve the current organization context from the subdomain.
 *
 * The middleware sets x-org-host from the request hostname subdomain.
 * This function reads that header and can be used in server components
 * to scope data fetches to the correct org.
 */
export async function getOrgContext(): Promise<{ orgSlug: string }> {
  const headerStore = await headers();
  const orgSlug = headerStore.get("x-org-host") || "";

  if (!orgSlug) {
    throw new Error("No org context found. Ensure middleware is setting x-org-host header.");
  }

  return { orgSlug };
}

/**
 * Require org context — throws if not available.
 * Use in server components and server actions that need org scoping.
 */
export async function requireOrgContext(): Promise<{ orgSlug: string }> {
  const ctx = await getOrgContext();
  if (!ctx.orgSlug) {
    throw new Error("Org context is required but not available.");
  }
  return ctx;
}
