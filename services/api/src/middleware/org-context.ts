import { sql } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";

import { dbAdmin } from "../lib/db";
import { getUser } from "./auth";

/** Resolved org context set on Hono context */
export interface OrgContext {
  orgId: string;
  slug: string;
}

/**
 * Org resolution middleware.
 *
 * Reads `x-org-host` header (same pattern as current proxy.ts) and resolves
 * the org from the hostname via DB lookup. Falls back to the org claim in the
 * JWT if the header is not present.
 */
export function orgContextMiddleware(): MiddlewareHandler {
  return async (c: Context, next) => {
    const orgHost = c.req.header("x-org-host");
    const user = getUser(c);

    let orgContext: OrgContext | null = null;

    if (orgHost) {
      orgContext = await resolveOrgFromHost(orgHost);
    } else if (user.orgId) {
      orgContext = await resolveOrgById(user.orgId);
    }

    if (!orgContext) {
      return c.json({ error: "Organization not found", code: "NOT_FOUND" }, 404);
    }

    c.set("orgId", orgContext.orgId);
    c.set("orgSlug", orgContext.slug);

    await next();
  };
}

/** Resolve org from hostname (e.g., "campname.playaos.app" -> org row) */
export async function resolveOrgFromHost(hostname: string): Promise<OrgContext | null> {
  // Extract subdomain from hostname
  const slug = hostname.split(":")[0]?.trim().toLowerCase().split(".")[0];
  if (!slug) return null;

  return resolveOrgBySlug(slug);
}

/** Look up org by slug */
export async function resolveOrgBySlug(slug: string): Promise<OrgContext | null> {
  const result = await dbAdmin.execute(sql`SELECT id, slug FROM organizations WHERE slug = ${slug} LIMIT 1`);
  const row = result[0] as { id: string; slug: string } | undefined;
  if (!row) return null;

  return { orgId: row.id, slug: row.slug };
}

/** Look up org by ID */
export async function resolveOrgById(orgId: string): Promise<OrgContext | null> {
  const result = await dbAdmin.execute(sql`SELECT id, slug FROM organizations WHERE id = ${orgId} LIMIT 1`);
  const row = result[0] as { id: string; slug: string } | undefined;
  if (!row) return null;

  return { orgId: row.id, slug: row.slug };
}

/** Helper to get orgId from Hono context */
export function getOrgId(c: Context): string {
  const orgId = c.get("orgId") as string | undefined;
  if (!orgId) {
    throw new Error("No org context — is orgContextMiddleware applied?");
  }
  return orgId;
}
