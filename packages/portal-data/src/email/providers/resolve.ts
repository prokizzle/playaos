import { getVaultSecret } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { organizations, orgIntegrations } from "@playa-os/db/schema";
import { decryptCredentials } from "@playa-os/portal-infra/crypto/integration";
import { and, eq } from "drizzle-orm";

import { formatFromAddress } from "./from-address";
import { ResendProvider } from "./resend";
import { type SesCredentials, SesProvider } from "./ses";
import type { SmtpCredentials } from "./smtp";
import { SmtpProvider } from "./smtp";
import type { EmailProvider } from "./types";

export async function getEmailProvider(orgId: string | null): Promise<EmailProvider> {
  // Platform scope
  if (orgId === null) {
    return resolvePlatformProvider();
  }

  // Look for org-configured transactional provider
  const integration = await resolveOrgIntegration(orgId);
  if (integration && integration.provider !== "ses")
    return instantiateProvider(integration.provider, integration.creds);

  const org = await dbAdmin.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { name: true, settings: true },
  });

  // Keep the initial sender name identical to the retry resolver below.
  const creds = integration?.creds ?? {};
  const fromName = readEmailFromName(org?.settings) ?? stripLineBreaks(org?.name ?? "PlayaOS");
  return new SesProvider(
    { ...creds, ...(creds.fromName === undefined ? { fromName } : {}) },
    { configuredIntegration: integration?.provider === "ses" },
  );
}

export interface OrgEmailSender {
  provider: EmailProvider;
  /** The From header to send this camp's mail with. */
  from: string;
}

/**
 * The provider and From for sending one camp's mail without the process-wide `EMAIL_FROM` or
 * the PlayaOS default name (PLA-1185). The retry executor uses it.
 *
 * - **Display name:** the camp's `settings.emailFromName`, else `organizations.name`, quoted or
 *   encoded as the header needs (`formatFromAddress`).
 * - **Provider and address:**
 *   - `smtp` whose login is an email address: the camp's own server, as that address. The server
 *     authenticated that mailbox, so it accepts mail from it.
 *   - `ses`: the camp's configured SES identity/credentials, defaulting to the managed identity.
 *   - Anything else goes through the PlayaOS-managed SES sender under the camp's name: no usable
 *     integration, a Resend integration, or an SMTP login that is not an address (SendGrid's
 *     `apikey`, SES SMTP access keys, Postmark tokens). Those accounts send only from domains or
 *     senders they have verified, and the integration settings record none. Asking them to send as
 *     the camp's contact email would fail every attempt, and count each failure against the camp's
 *     circuit breakers.
 */
export async function getOrgEmailSender(orgId: string): Promise<OrgEmailSender> {
  const org = await dbAdmin.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { name: true, settings: true },
  });
  if (!org) throw new Error(`Organization not found: ${orgId}`);

  const fromName = readEmailFromName(org.settings) ?? stripLineBreaks(org.name);
  const integration = await resolveOrgIntegration(orgId);

  if (integration?.provider === "resend" && integration.creds.fromAddress !== undefined) {
    const provider = instantiateProvider("resend", integration.creds);
    const address = integration.creds.fromAddress;
    if (typeof address !== "string") throw new Error("Invalid Resend sender configuration");
    const name = typeof integration.creds.fromName === "string" ? integration.creds.fromName : fromName;
    return { provider, from: formatFromAddress(name, address) };
  }
  const login = integration?.provider === "smtp" ? integration.creds.user : undefined;
  if (integration && isEmailAddress(login)) {
    return { provider: instantiateProvider("smtp", integration.creds), from: formatFromAddress(fromName, login) };
  }

  const sesCreds = integration?.provider === "ses" ? (integration.creds as SesCredentials) : {};
  const provider = new SesProvider(
    { ...sesCreds, ...(sesCreds.fromName === undefined ? { fromName } : {}) },
    { configuredIntegration: integration?.provider === "ses" },
  );
  return {
    provider,
    from: formatFromAddress(provider.fromName, provider.fromAddress, { encodeNonAscii: true }),
  };
}

/**
 * The org's active transactional integration with resolved credentials, or null. Missing/empty
 * credentials (e.g. a deleted Vault secret) count as no integration, so callers fall through to
 * the SES fallback rather than constructing a provider with undefined values.
 */
async function resolveOrgIntegration(
  orgId: string,
): Promise<{ provider: string; creds: Record<string, unknown> } | null> {
  const integration = await dbAdmin.query.orgIntegrations.findFirst({
    where: and(
      eq(orgIntegrations.orgId, orgId),
      eq(orgIntegrations.category, "transactional"),
      eq(orgIntegrations.isActive, true),
    ),
  });
  if (!integration) return null;

  const creds = await resolveCredentials(integration);
  return Object.keys(creds).length > 0 ? { provider: integration.provider, creds } : null;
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
export async function resolveCredentials(integration: {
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
      return new ResendProvider(
        creds.apiKey as string,
        creds.fromAddress === undefined
          ? undefined
          : { fromAddress: creds.fromAddress as string, fromName: creds.fromName as string | undefined },
      );
    case "ses":
      return new SesProvider(creds as SesCredentials, { configuredIntegration: true });
    case "smtp":
      return new SmtpProvider(creds as unknown as SmtpCredentials);
    default:
      throw new Error(`Unknown email provider: ${provider}`);
  }
}

function getFallbackSes(): SesProvider {
  return new SesProvider();
}

/** The org's configured sender name, or null when unset, blank or containing a line break. */
function readEmailFromName(settings: unknown): string | null {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return null;
  const value = (settings as Record<string, unknown>).emailFromName;
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed || /[\r\n]/.test(trimmed)) return null;
  return trimmed;
}

function stripLineBreaks(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function isEmailAddress(value: unknown): value is string {
  return typeof value === "string" && /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(value);
}
