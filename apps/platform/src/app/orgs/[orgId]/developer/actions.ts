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
  ApiKeyLimitError,
  type ApiKeyScope,
  campKeys,
  createApiKey,
  dbAdmin,
  getOrgConfig,
  getProfileIdBySupabaseUser,
  listApiKeys,
  oauthClients,
  revokeApiKey,
} from "@playa-os/db";
import { and, desc, eq, isNull } from "drizzle-orm";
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

/** An embed camp key (pk_live_*) and its per-key allowed-embed-origins (PLA-934). */
export interface EmbedKeyRow {
  id: string;
  name: string;
  /** Masked for display — the full key is public but there is no reason to surface it here. */
  keyMasked: string;
  allowedEmbedOrigins: string[];
  createdAt: string | null;
}

export interface UpdateEmbedOriginsResult {
  success: boolean;
  origins?: string[];
  error?: string;
}

export interface DeveloperPageData {
  keys: ApiKeyRow[];
  embedKeys: EmbedKeyRow[];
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
  embedBaseUrl: string;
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
  // The org is at MAX_ACTIVE_API_KEYS_PER_ORG; the message tells the admin what to do.
  if (err instanceof ApiKeyLimitError) {
    return err.message;
  }
  if (
    err instanceof Error &&
    (err.message === "not_authenticated" ||
      err.message === "not_authorized" ||
      err.message === "Expiration must be in the future" ||
      err.message.startsWith("Invalid origin"))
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

  const [keys, org, embedKeyRows] = await Promise.all([
    listApiKeys(orgId),
    getOrgConfig(orgId),
    dbAdmin.query.campKeys.findMany({
      where: and(eq(campKeys.orgId, orgId), isNull(campKeys.revokedAt)),
      columns: { id: true, name: true, key: true, allowedEmbedOrigins: true, createdAt: true },
      orderBy: (k, { asc }) => [asc(k.createdAt)],
    }),
  ]);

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
    embedKeys: embedKeyRows.map((k) => ({
      id: k.id,
      name: k.name,
      keyMasked: maskCampKey(k.key),
      allowedEmbedOrigins: k.allowedEmbedOrigins ?? [],
      createdAt: k.createdAt ?? null,
    })),
    mcpUrl,
    availableScopes: API_KEY_SCOPES,
  };
}

/** Mask a public camp key for display: `pk_live_…abcd`. */
function maskCampKey(key: string): string {
  return key.length > 12 ? `${key.slice(0, 8)}…${key.slice(-4)}` : key;
}

/**
 * Validate + normalize a single embed-origin allowlist entry to the exact forms the shared
 * matcher (`@playa-os/shared/embed`) accepts. Returns the normalized entry, or `null` if invalid.
 * - exact origin: `https://example.com` (path/query/hash rejected)
 * - subdomain wildcard: `*.example.com`
 * - path wildcard: `https://example.com/*` → normalized to `{origin}/*`
 */
function normalizeEmbedOrigin(entry: string): string | null {
  const t = entry.trim();
  if (!t) return null;

  // Subdomain wildcard: accept `*.example.com` and a scheme-prefixed `https://*.example.com`,
  // canonicalizing both to the scheme-less `*.host` form the shared matcher expects. (The URL
  // parser tolerates `*` in a host, so a scheme-prefixed wildcard would otherwise slip through the
  // exact branch as dead config that never matches.)
  const wildcardHost = t.startsWith("*.") ? t.slice(2) : /^https?:\/\/\*\.(.+)$/i.exec(t)?.[1];
  if (wildcardHost !== undefined) {
    const host = wildcardHost.replace(/\/.*$/, "").toLowerCase();
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? `*.${host}` : null;
  }

  // Path wildcard: https://example.com/* → normalized to `{origin}/*`.
  if (t.endsWith("/*")) {
    try {
      const origin = new URL(t.slice(0, -1)).origin;
      return isHttpOrigin(origin) ? `${origin}/*` : null;
    } catch {
      return null;
    }
  }

  // Exact origin: bare scheme+host, no path/query/hash. Case-insensitive (the URL parser lowercases
  // the host, so an uppercase-but-valid origin normalizes rather than erroring).
  try {
    const u = new URL(t);
    if (u.pathname !== "/" || u.search || u.hash) return null;
    return isHttpOrigin(u.origin) ? u.origin : null;
  } catch {
    return null;
  }
}

/** An http(s) origin with a real host and no leftover wildcard (browser origins are always http[s]). */
function isHttpOrigin(origin: string): boolean {
  return (origin.startsWith("https://") || origin.startsWith("http://")) && !origin.includes("*");
}

const updateOriginsSchema = z.object({
  orgId: z.string().uuid(),
  campKeyId: z.string().uuid("Invalid key id"),
  // A valid origin is short (host ≤ 253 chars + scheme + optional `/*`); bound each entry so an
  // accidental large paste fails fast rather than bloating the row / error payload.
  origins: z.array(z.string().max(300, "Origin is too long")).max(50, "Too many origins (max 50)"),
});

/**
 * Set a camp key's `allowed_embed_origins` (PLA-934). Owner/super_admin-of-org only. Entries are
 * validated + normalized + de-duplicated; an empty result stores `NULL` (no third-party origin
 * permitted). The embed API's CORS cache is a different process (services/api) so changes propagate
 * within its cache TTL (≤5 min) rather than instantly.
 */
export async function updateAllowedEmbedOriginsAction(input: {
  orgId: string;
  campKeyId: string;
  origins: string[];
}): Promise<UpdateEmbedOriginsResult> {
  try {
    const parsed = updateOriginsSchema.parse(input);
    await authorize(parsed.orgId);

    const normalized: string[] = [];
    for (const raw of parsed.origins) {
      if (!raw.trim()) continue;
      const n = normalizeEmbedOrigin(raw);
      if (!n) throw new Error(`Invalid origin: ${raw.trim()}`);
      if (!normalized.includes(n)) normalized.push(n);
    }

    const result = await dbAdmin
      .update(campKeys)
      .set({ allowedEmbedOrigins: normalized.length > 0 ? normalized : null })
      .where(and(eq(campKeys.id, parsed.campKeyId), eq(campKeys.orgId, parsed.orgId)))
      .returning({ id: campKeys.id });

    if (result.length === 0) throw new Error("not_authorized"); // key not in this org

    revalidatePath(`/orgs/${parsed.orgId}/developer`);
    return { success: true, origins: normalized };
  } catch (err) {
    return { success: false, error: errorMessage(err) };
  }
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
    apiBaseUrl: `https://api.${baseDomain()}`,
    embedBaseUrl: hostUrl(orgHost(org)),
    authBaseUrl: `https://auth.${baseDomain()}`,
    skillUrl: `https://${baseDomain()}/skills/playaos-sdk-setup.md`,
  };
}

export interface ProvisionSdkSecretResult {
  success: boolean;
  confidentialClientId?: string;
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
      confidentialClientId: client.supabaseClientId ?? client.clientId,
    };
  } catch (err) {
    const error = err instanceof Error ? err.message : "Provisioning failed";
    // biome-ignore lint/suspicious/noConsole: tagged server-side ops observability
    console.error("[platform][sdk-oauth-provision]", { orgId, error });
    return { success: false, error: "Failed to provision SDK client secret. Check AUTH_ADMIN_API_TOKEN." };
  }
}
