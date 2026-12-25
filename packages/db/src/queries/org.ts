import { eq } from "drizzle-orm";

import { dbAdmin } from "../client";
import { organizations } from "../schema/schema";

/**
 * Get organization config. Used by the MCP `playaos_get_org` tool to expose
 * camp settings (terminology, features, branding) so AI agents understand
 * the org's customization without needing to call multiple endpoints.
 */
export async function getOrgConfig(orgId: string) {
  return dbAdmin.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: {
      id: true,
      name: true,
      slug: true,
      preset: true,
      customDomain: true,
      settings: true,
      features: true,
      plan: true,
      logoUrl: true,
      tagline: true,
      description: true,
    },
  });
}
