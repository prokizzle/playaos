"use server";

/**
 * Server actions for the Developer settings page (API key management).
 *
 * All actions:
 *   1. Validate the user is super_admin
 *   2. Resolve orgId from the authenticated portal session
 *   3. Call the corresponding helper in @playa-os/db
 *   4. Invalidate the settings cache
 *
 * `createApiKeyAction` is the only path that ever returns a raw key — and
 * only once, immediately after creation. The hash is what's stored; raw
 * keys cannot be retrieved later.
 */

import { API_KEY_SCOPES, type ApiKeyScope, createApiKey, getOrgConfig, listApiKeys, revokeApiKey } from "@playa-os/db";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { z } from "zod";

const createSchema = z.object({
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

async function requireSuperAdmin() {
  const ctx = await requireOrgContext();
  if (ctx.role !== "super_admin") {
    throw new Error("Only super admins can manage API keys");
  }
  return ctx;
}

export async function createApiKeyAction(input: {
  name: string;
  scopes: string[];
  expiresAt: string | null;
}): Promise<CreateApiKeyResult> {
  const result = await withErrorHandling(
    async () => {
      const ctx = await requireSuperAdmin();
      const parsed = createSchema.parse(input);
      const expiresAtDate = parsed.expiresAt ? new Date(parsed.expiresAt) : null;
      if (expiresAtDate && expiresAtDate.getTime() <= Date.now()) {
        throw new Error("Expiration must be in the future");
      }

      const created = await createApiKey({
        orgId: ctx.orgId,
        name: parsed.name,
        scopes: parsed.scopes as ApiKeyScope[],
        createdByUserId: ctx.userId,
        expiresAt: expiresAtDate,
      });

      invalidate.settingsDeveloper();
      return created;
    },
    { action: "createApiKey" },
  );

  if (!result.success) {
    return { success: false, error: result.error };
  }
  return { success: true, rawKey: result.data.rawKey, id: result.data.id };
}

export async function revokeApiKeyAction(keyId: string): Promise<RevokeApiKeyResult> {
  const result = await withErrorHandling(
    async () => {
      const ctx = await requireSuperAdmin();
      const parsed = z.string().uuid("Invalid key id").parse(keyId);
      await revokeApiKey(ctx.orgId, parsed);
      invalidate.settingsDeveloper();
    },
    { action: "revokeApiKey" },
  );
  return { success: result.success, error: result.success ? undefined : result.error };
}

/**
 * Load all data the Developer page needs in one round-trip. Lives in this
 * "use server" module (not page.tsx) because Turbopack's RSC bundler pulls
 * @playa-os/db's `postgres` dependency into the client graph when imported
 * directly from a Server Component, but handles "use server" boundaries
 * cleanly. Also enforces super_admin gating.
 */
export async function loadDeveloperPageData(): Promise<{
  keys: Array<{
    id: string;
    name: string;
    scopes: string[];
    lastUsedAt: string | null;
    expiresAt: string | null;
    createdAt: string | null;
  }>;
  mcpUrl: string;
  availableScopes: readonly string[];
}> {
  const ctx = await requireSuperAdmin();
  const [keys, org] = await Promise.all([listApiKeys(ctx.orgId), getOrgConfig(ctx.orgId)]);

  // Use the same base-domain source as `src/lib/org-context.ts` so the MCP
  // URL is correct in non-prod environments and survives a domain change.
  const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";
  const host = org?.customDomain ?? `${org?.slug ?? "your-camp"}.${baseDomain}`;
  const mcpUrl = host.startsWith("localhost") || host.includes("local.") ? `http://${host}` : `https://${host}`;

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
