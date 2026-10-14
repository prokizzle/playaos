import { dbAdmin } from "@playa-os/db/client";
import { organizations, orgIntegrations } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import { Resend } from "resend";
import { z } from "zod";

import { EmailAdminError } from "./admin-delivery";
import { resolveCredentials } from "./providers/resolve";

export async function marketingContext(orgId: string) {
  const integration = await dbAdmin.query.orgIntegrations.findFirst({
    where: and(
      eq(orgIntegrations.orgId, orgId),
      eq(orgIntegrations.provider, "resend"),
      eq(orgIntegrations.isActive, true),
    ),
  });
  if (!integration)
    throw new EmailAdminError("validation", "Configure this camp's Resend integration before using marketing email");
  const credentials = await resolveCredentials(integration);
  if (typeof credentials.apiKey !== "string" || !credentials.apiKey)
    throw new EmailAdminError("validation", "Resend integration credentials are missing");
  const org = await dbAdmin.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
  if (!org) throw new EmailAdminError("not_found", "Camp not found");
  const metadata = z
    .object({
      fromAddress: z.string().optional(),
      replyTo: z.string().optional(),
      segmentIds: z.record(z.string(), z.string()).optional(),
    })
    .parse(integration.metadata);
  return { resend: new Resend(credentials.apiKey), integration, org, metadata };
}
