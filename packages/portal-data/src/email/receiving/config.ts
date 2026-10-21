import "server-only";

import { getVaultSecret, type Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { organizations } from "@playa-os/db/schema/organizations";
import { orgIntegrations } from "@playa-os/db/schema/webhooks-integrations";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { EmailConfigurationError, ReceivingError } from "./types";

export const receivingConfigSchema = z
  .object({
    enabled: z.boolean(),
    provider: z.enum(["ses", "resend"]),
    inboundDomain: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/),
    integrationId: z.string().uuid(),
    forwardingIntegrationId: z.string().uuid(),
  })
  .strict();
export type ReceivingConfig = z.infer<typeof receivingConfigSchema>;

export type EmailIntegrationDatabase = Pick<typeof dbAdmin, "query" | "execute"> | Tx;

export async function loadEmailIntegration(
  orgId: string,
  integrationId: string,
  database: EmailIntegrationDatabase = dbAdmin,
) {
  const integration = await database.query.orgIntegrations.findFirst({
    where: and(
      eq(orgIntegrations.id, integrationId),
      eq(orgIntegrations.orgId, orgId),
      eq(orgIntegrations.scope, "org"),
      eq(orgIntegrations.isActive, true),
    ),
    columns: { id: true, provider: true, credentialsVaultId: true },
  });
  if (!integration || !["ses", "resend"].includes(integration.provider) || !integration.credentialsVaultId)
    throw new EmailConfigurationError("Email integration is unavailable");
  const credentials = await getVaultSecret(integration.credentialsVaultId, { db: database });
  if (!credentials) throw new EmailConfigurationError("Email integration credentials are unavailable");
  return { id: integration.id, provider: integration.provider, credentials };
}

export async function loadReceivingContext(hostname: string, provider: string) {
  const base = process.env.NEXT_PUBLIC_BASE_DOMAIN?.toLowerCase();
  const host = hostname.toLowerCase();
  const suffix = base ? `.${base}` : "";
  const slug = suffix && host.endsWith(suffix) ? host.slice(0, -suffix.length) : "";
  if (!slug || slug.includes(".")) throw new ReceivingError("Inbound routing not configured", 503);
  const org = await dbAdmin.query.organizations.findFirst({
    where: eq(organizations.slug, slug),
    columns: { id: true, settings: true },
  });
  if (!org) throw new ReceivingError("Camp not found", 404);
  const settings = org.settings as Record<string, unknown> | null;
  const parsed = receivingConfigSchema.safeParse(settings?.emailReceiving);
  if (!parsed.success || !parsed.data.enabled) throw new ReceivingError("Inbound replies are not enabled", 503);
  const config = parsed.data;
  if (config.provider !== provider) throw new ReceivingError("Receiving provider is not selected", 403);
  const integration = await loadEmailIntegration(org.id, config.integrationId);
  if (integration.provider !== provider) throw new ReceivingError("Receiving integration does not match provider", 503);
  const credentials = z.record(z.string(), z.unknown()).safeParse(integration.credentials.receiving);
  if (!credentials.success) throw new ReceivingError("Receiving credentials are not configured", 503);
  return { orgId: org.id, hostname, config, credentials: credentials.data };
}

/** Privileged operator helper, not a browser action. Caller must authorize camp administration. */
export async function configureEmailReceiving(orgId: string, input: unknown): Promise<void> {
  const config = receivingConfigSchema.parse(input);
  const incoming = await loadEmailIntegration(orgId, config.integrationId);
  if (incoming.provider !== config.provider)
    throw new ReceivingError("Receiving integration does not match provider", 400);
  await loadEmailIntegration(orgId, config.forwardingIntegrationId);
  const updated = await dbAdmin.execute(sql`update public.organizations
    set settings=jsonb_set(coalesce(settings,'{}'::jsonb),'{emailReceiving}',${JSON.stringify(config)}::jsonb)
    where id=${orgId}::uuid returning id`);
  if (!updated.length) throw new ReceivingError("Camp not found", 404);
}
