import { getVaultSecret } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { organizations, orgIntegrations } from "@playa-os/db/schema";
import { decryptCredentials } from "@playa-os/portal-infra/crypto/integration";
import { and, eq } from "drizzle-orm";

import { ResendProvider } from "./resend";
import { SesProvider } from "./ses";
import type { SmtpCredentials } from "./smtp";
import { SmtpProvider } from "./smtp";
import type { EmailProvider } from "./types";

export async function getEmailProvider(orgId: string | null): Promise<EmailProvider> {
  // Platform scope
  if (orgId === null) {
    return resolvePlatformProvider();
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
    const creds = await resolveCredentials(integration);
    // Missing/empty credentials (e.g. a deleted Vault secret) fall through to the
    // SES fallback rather than constructing a provider with undefined values.
    if (Object.keys(creds).length > 0) return instantiateProvider(integration.provider, creds);
  }

  const org = await dbAdmin.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { settings: true },
  });

  // Fallback: PlayaOS-managed SES sender. This is available to every camp.
  return new SesProvider({ fromName: getEmailFromName(org?.settings) });
}

async function resolvePlatformProvider(): Promise<EmailProvider> {
  const integration = await dbAdmin.query.orgIntegrations.findFirst({
    where: and(eq(orgIntegrations.scope, "platform"), eq(orgIntegrations.isActive, true)),
  });

  if (integration) {
    const creds = await resolveCredentials(integration);
    // Missing/empty credentials (e.g. a deleted Vault secret) fall through to the
    // SES fallback rather than constructing a provider with undefined values.
    if (Object.keys(creds).length > 0) return instantiateProvider(integration.provider, creds);
  }

  // Bootstrap fallback: use platform-managed SES
  return getFallbackSes();
}

/**
 * Resolve an integration's credentials (ADR-053). Preferred path reads the
 * decrypted secret from Supabase Vault by `credentialsVaultId`. Transitional
 * fallback for rows not yet backfilled: a legacy env-key-encrypted string is
 * decrypted; a raw plaintext object (older services/api tRPC writes) is used
 * as-is. The fallback is removed in a follow-up once the backfill completes.
 */
async function resolveCredentials(integration: {
  credentialsVaultId: string | null;
  credentials: unknown;
}): Promise<Record<string, unknown>> {
  if (integration.credentialsVaultId) {
    const secret = await getVaultSecret(integration.credentialsVaultId);
    if (secret) return secret;
  }
  const raw = integration.credentials;
  if (typeof raw === "string") return decryptCredentials(raw);
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  return {};
}

function instantiateProvider(provider: string, creds: Record<string, unknown>): EmailProvider {
  switch (provider) {
    case "resend":
      return new ResendProvider(creds.apiKey as string);
    case "ses":
      return new SesProvider(creds as { region?: string; fromName?: string });
    case "smtp":
      return new SmtpProvider(creds as unknown as SmtpCredentials);
    default:
      throw new Error(`Unknown email provider: ${provider}`);
  }
}

function getFallbackSes(): SesProvider {
  return new SesProvider();
}

function getEmailFromName(settings: unknown): string {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return "PlayaOS";
  const value = (settings as Record<string, unknown>).emailFromName;
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) return "PlayaOS";
  if (/[\r\n]/.test(trimmed)) return "PlayaOS";
  return trimmed;
}
