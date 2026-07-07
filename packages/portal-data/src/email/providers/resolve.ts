import { dbAdmin } from "@playa-os/db/client";
import { PLANS, toPlanId } from "@playa-os/db/plans";
import { organizations, orgIntegrations } from "@playa-os/db/schema";
import { decryptCredentials } from "@playa-os/portal-infra/crypto/integration";
import { PlanLimitError } from "@playa-os/portal-infra/errors/errors";
import { and, eq } from "drizzle-orm";

import { ResendProvider } from "./resend";
import type { SmtpCredentials } from "./smtp";
import { SmtpProvider } from "./smtp";
import type { EmailProvider } from "./types";

export async function getEmailProvider(orgId: string | null): Promise<EmailProvider> {
  // Platform scope
  if (orgId === null) {
    return resolvePlatformProvider();
  }

  // Org scope — check plan first
  const org = await dbAdmin.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { plan: true },
  });

  const planId = toPlanId(org?.plan);
  const plan = PLANS[planId];

  if (planId === "free") {
    throw new PlanLimitError({
      limitName: "email",
      currentCount: 0,
      maxAllowed: 0,
      planName: plan.name,
    });
  }

  // Look for org-configured transactional provider
  const integration = await dbAdmin.query.orgIntegrations.findFirst({
    where: and(
      eq(orgIntegrations.orgId, orgId),
      eq(orgIntegrations.category, "transactional"),
      eq(orgIntegrations.isActive, true),
    ),
  });

  if (integration) {
    return instantiateProvider(integration.provider, integration.credentials);
  }

  // Fallback: PlayaOS Resend with env key
  return getFallbackResend();
}

async function resolvePlatformProvider(): Promise<EmailProvider> {
  const integration = await dbAdmin.query.orgIntegrations.findFirst({
    where: and(eq(orgIntegrations.scope, "platform"), eq(orgIntegrations.isActive, true)),
  });

  if (integration) {
    return instantiateProvider(integration.provider, integration.credentials);
  }

  // Bootstrap fallback: use env var
  return getFallbackResend();
}

function instantiateProvider(provider: string, encryptedCredentials: unknown): EmailProvider {
  const creds = decryptCredentials(encryptedCredentials as string);

  switch (provider) {
    case "resend":
      return new ResendProvider(creds.apiKey as string);
    case "smtp":
      return new SmtpProvider(creds as unknown as SmtpCredentials);
    default:
      throw new Error(`Unknown email provider: ${provider}`);
  }
}

function getFallbackResend(): ResendProvider {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY environment variable is not set");
  return new ResendProvider(key);
}
