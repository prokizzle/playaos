"use server";

/**
 * Server actions for the platform Developer page (API key management).
 *
 * Ported from apps/portal/src/app/admin/settings/developer/actions.ts. Differences:
 *   - The org is an explicit argument (the route param), not the session org.
 *   - The caller is a Supabase platform user; authz uses requireOrgAccess
 *     (the shared owner/super_admin-of-org gate from the org-admins plan).
 *
 * createApiKeyAction is the only path that ever returns a raw key — once,
 * immediately after creation. The verification path (validateApiKey) is unchanged.
 * No tRPC, no api-client — these reuse the @playa-os/db key helpers directly.
 */

import { revalidatePath } from "next/cache";

import {
  API_KEY_SCOPES,
  type ApiKeyScope,
  createApiKey,
  dbAdmin,
  getOrgConfig,
  getProfileIdBySupabaseUser,
  listApiKeys,
  oauthClients,
  revokeApiKey,
} from "@playa-os/db";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";

import { provisionOAuthClient } from "@/lib/auth-admin-client";
import { getPlatformUser, requireOrgAccess } from "@/lib/platform-auth";

const createSchema = z.object({
  orgId: z.string().uuid(),
  name: z.string().trim().min(1, "Name is required").max(100, "Name must be 100 characters or fewer"),
  scopes: z
    .array(z.enum(API_KEY_SCOPES))
    .min(1, "Select at least one scope")
    .max(API_KEY_SCOPES.length, "Too many scopes"),
  expiresAt: z
    .string()
    .nullable()
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : v))
    .refine((v) => v === null || !Number.isNaN(Date.parse(v)), "Expiration must be a valid date"),
});

const revokeSchema = z.object({
  orgId: z.string().uuid(),
  keyId: z.string().uuid("Invalid key id"),
});

export interface CreateApiKeyResult {
  success: boolean;
  rawKey?: string;
  id?: string;
  error?: string;
}

export interface RevokeApiKeyResult {
  success: boolean;
  error?: string;
}

export interface ApiKeyRow {
  id: string;
  name: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string | null;
}

export interface DeveloperPageData {
  keys: ApiKeyRow[];
  mcpUrl: string;
  availableScopes: readonly string[];
}

export interface SdkConfig {
  orgId: string;
  orgSlug: string;
  clientId: string | null;
  hasConfidentialClient: boolean;
  confidentialClientId: string | null;
  apiBaseUrl: string;
  authBaseUrl: string;
  skillUrl: string;
}

function baseDomain(): string {
  return process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";
}

/** The org's public host: its custom domain, otherwise `{slug}.{BASE_DOMAIN}`. */
function orgHost(org: { slug: string | null; customDomain: string | null } | null | undefined): string {
  return org?.customDomain ?? `${org?.slug ?? "your-camp"}.${baseDomain()}`;
}

/** Scheme-aware URL for a host: `http://` for local dev hosts, `https://` otherwise. */
function hostUrl(host: string): string {
  return host.startsWith("localhost") || host.includes("local.") ? `http://${host}` : `https://${host}`;
}

/**
 * Resolve the platform user and verify owner/super_admin of the target org.
 *
 * Returns the caller's **profile id** in the org (`profiles.id`) — the value
 * `api_keys.created_by_user_id` FKs — or `null` when the caller is a pure org
 * owner with no profile row in that org. The Supabase auth user id is NOT a
 * valid `created_by_user_id` (that column references `profiles.id`, not
 * `profiles.supabase_user_id`); passing it would hit a FK violation.
 */
async function authorize(orgId: string): Promise<{ profileId: string | null }> {
  const user = await getPlatformUser();
  if (!user) throw new Error("not_authenticated");
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) throw new Error("not_authorized");
  const profileId = await getProfileIdBySupabaseUser(user.id, orgId);
  return { profileId };
}

/**
 * Surface only known, intentional messages to the browser. Any other Error
 * (DB-driver details, internal failures) is collapsed to a generic message so
 * we don't leak internals.
 */
function errorMessage(err: unknown): string {
  if (err instanceof z.ZodError) {
    return err.issues[0]?.message ?? "Invalid input";
  }
  if (
    err instanceof Error &&
    (err.message === "not_authenticated" ||
      err.message === "not_authorized" ||
      err.message === "Expiration must be in the future")
  ) {
    return err.message;
  }
  return "Something went wrong";
}

export async function createApiKeyAction(input: {
  orgId: string;
  name: string;
  scopes: string[];
  expiresAt: string | null;
}): Promise<CreateApiKeyResult> {
  try {
    const parsed = createSchema.parse(input);
    const { profileId } = await authorize(parsed.orgId);

    const expiresAtDate = parsed.expiresAt ? new Date(parsed.expiresAt) : null;
    if (expiresAtDate && expiresAtDate.getTime() <= Date.now()) {
      throw new Error("Expiration must be in the future");
    }

    const created = await createApiKey({
      orgId: parsed.orgId,
      name: parsed.name,
      scopes: parsed.scopes as ApiKeyScope[],
      createdByUserId: profileId ?? undefined,
      expiresAt: expiresAtDate,
    });

    revalidatePath(`/orgs/${parsed.orgId}/developer`);
    return { success: true, rawKey: created.rawKey, id: created.id };
  } catch (err) {
    return { success: false, error: errorMessage(err) };
  }
}

export async function revokeApiKeyAction(input: { orgId: string; keyId: string }): Promise<RevokeApiKeyResult> {
  try {
    const parsed = revokeSchema.parse(input);
    await authorize(parsed.orgId);
    await revokeApiKey(parsed.orgId, parsed.keyId);
    revalidatePath(`/orgs/${parsed.orgId}/developer`);
    return { success: true };
  } catch (err) {
    return { success: false, error: errorMessage(err) };
  }
}

/**
 * Load everything the Developer page needs in one round-trip, behind a
 * "use server" boundary (importing @playa-os/db query helpers directly into a
 * Server Component pulls the `postgres` driver into the RSC graph). Returns
 * `null` when the caller is not a super_admin of the org (the page renders a
 * not-found / forbidden state).
 */
export async function loadDeveloperPageData(orgId: string): Promise<DeveloperPageData | null> {
  try {
    await authorize(orgId);
  } catch {
    return null;
  }

  const [keys, org] = await Promise.all([listApiKeys(orgId), getOrgConfig(orgId)]);

  const mcpUrl = hostUrl(orgHost(org));

  return {
    keys: keys.map((k) => ({
      id: k.id,
      name: k.name,
      scopes: (k.scopes ?? []) as string[],
      lastUsedAt: k.lastUsedAt ?? null,
      expiresAt: k.expiresAt ?? null,
      createdAt: k.createdAt ?? null,
    })),
    mcpUrl,
    availableScopes: API_KEY_SCOPES,
  };
}

/**
 * Resolve the six connection values a camp's app needs to wire up `@playaos/sdk`.
 * Gated identically to `loadDeveloperPageData`: returns `null` when the caller is
 * not a super_admin of the org (or the org is not found).
 */
export async function loadSdkConfig(orgId: string): Promise<SdkConfig | null> {
  try {
    await authorize(orgId);
  } catch {
    return null;
  }

  const org = await getOrgConfig(orgId);
  if (!org) return null;

  const clients = await dbAdmin.query.oauthClients.findMany({
    where: eq(oauthClients.orgId, orgId),
    orderBy: [desc(oauthClients.createdAt)],
  });
  const activePortalClient = clients.find((client) => client.name === "Camp portal" && !client.revokedAt);
  const confidentialClient = clients.find((client) => client.name === SDK_CLIENT_NAME && !client.revokedAt);

  return {
    orgId: org.id,
    orgSlug: org.slug,
    clientId: activePortalClient ? (activePortalClient.supabaseClientId ?? activePortalClient.clientId) : null,
    hasConfidentialClient: confidentialClient !== undefined,
    confidentialClientId: confidentialClient
      ? (confidentialClient.supabaseClientId ?? confidentialClient.clientId)
      : null,
    apiBaseUrl: hostUrl(orgHost(org)),
    authBaseUrl: `https://auth.${baseDomain()}`,
    skillUrl: `https://${baseDomain()}/skills/playaos-sdk-setup.md`,
  };
}

export interface ProvisionSdkSecretResult {
  success: boolean;
  clientSecret?: string;
  error?: string;
}

const SDK_CLIENT_NAME = "Camp portal SDK";

function portalCallbackUrl(slug: string | null): string {
  return `https://${orgHost({ slug, customDomain: null })}/login/sso-callback`;
}

export async function provisionSdkClientSecret(
  orgId: string,
  _prev: ProvisionSdkSecretResult,
  _formData: FormData,
): Promise<ProvisionSdkSecretResult> {
  try {
    await authorize(orgId);
  } catch {
    return { success: false, error: "not_authorized" };
  }

  const org = await getOrgConfig(orgId);
  if (!org) return { success: false, error: "org_not_found" };

  const clients = await dbAdmin.query.oauthClients.findMany({
    where: eq(oauthClients.orgId, orgId),
    orderBy: [desc(oauthClients.createdAt)],
  });

  const existing = clients.find((c) => c.name === SDK_CLIENT_NAME && !c.revokedAt);
  if (existing) {
    return {
      success: false,
      error:
        "A confidential SDK client already exists. Revoke it on the Integrations page before generating a new one.",
    };
  }

  try {
    const client = await provisionOAuthClient({
      orgId: org.id,
      label: SDK_CLIENT_NAME,
      clientType: "confidential",
      redirectUris: [portalCallbackUrl(org.slug)],
      requiresShortSession: false,
      clientSecretRef: "SDK_CONFIDENTIAL",
    });

    revalidatePath(`/orgs/${orgId}/developer/setup`);
    revalidatePath(`/orgs/${orgId}/developer`);

    return {
      success: true,
      clientSecret: client.clientSecret ?? undefined,
    };
  } catch (err) {
    const error = err instanceof Error ? err.message : "Provisioning failed";
    // biome-ignore lint/suspicious/noConsole: tagged server-side ops observability
    console.error("[platform][sdk-oauth-provision]", { orgId, error });
    return { success: false, error: "Failed to provision SDK client secret. Check AUTH_ADMIN_API_TOKEN." };
  }
}
