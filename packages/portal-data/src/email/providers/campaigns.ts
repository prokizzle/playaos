import { dbAdmin } from "@playa-os/db/client";
import { orgIntegrations } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

/** Returns true if the org has an active campaigns integration (e.g. Brevo campaigns). */
export async function hasCampaignsIntegration(orgId: string): Promise<boolean> {
  const row = await dbAdmin.query.orgIntegrations.findFirst({
    where: and(
      eq(orgIntegrations.orgId, orgId),
      eq(orgIntegrations.category, "campaigns"),
      eq(orgIntegrations.isActive, true),
    ),
    columns: { id: true },
  });
  return row !== undefined;
}
