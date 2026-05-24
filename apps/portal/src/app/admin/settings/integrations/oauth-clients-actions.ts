"use server";

import { dbAdmin, oauthClients } from "@playa-os/db";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import bcrypt from "bcryptjs";
import { and, eq, isNull } from "drizzle-orm";

import { randomBytes } from "node:crypto";

export interface OAuthClientListItem {
  id: string;
  clientId: string;
  name: string;
  type: "public" | "confidential";
  redirectUris: string[];
  requiresShortSession: boolean;
  createdAt: string | null;
  lastUsedAt: string | null;
}

export interface CreateOAuthClientInput {
  name: string;
  type: "public" | "confidential";
  redirectUris: string[];
  requiresShortSession?: boolean;
}

export interface CreateOAuthClientResult {
  client: OAuthClientListItem;
  /** Only present when type === "confidential". Shown ONCE; not stored unhashed. */
  clientSecret?: string;
}

function randomToken(prefix: string): string {
  return `${prefix}_${randomBytes(32).toString("base64url")}`;
}

/**
 * Returns active (non-revoked) OAuth client registrations for the admin's org.
 * Used by the admin → settings → integrations page to render the OAuth-clients
 * panel (PLA-573 T22).
 */
export async function listOAuthClients() {
  return withErrorHandling(
    async (): Promise<OAuthClientListItem[]> => {
      const { orgId } = await requireAdminContext();
      const rows = await dbAdmin.query.oauthClients.findMany({
        columns: {
          id: true,
          clientId: true,
          name: true,
          type: true,
          redirectUris: true,
          requiresShortSession: true,
          createdAt: true,
          lastUsedAt: true,
        },
        where: and(eq(oauthClients.orgId, orgId), isNull(oauthClients.revokedAt)),
      });
      return rows.map((r) => ({ ...r, type: r.type as "public" | "confidential" }));
    },
    { action: "listOAuthClients" },
  );
}

/**
 * Registers a new OAuth client for the admin's org. Returns the inserted row;
 * for `confidential` clients also returns a freshly-generated client secret —
 * shown once to the admin and NOT recoverable later (only the bcrypt hash is
 * persisted). Public clients have no secret (PKCE only).
 */
export async function createOAuthClient(input: CreateOAuthClientInput) {
  return withErrorHandling(
    async (): Promise<CreateOAuthClientResult> => {
      const { orgId } = await requireAdminContext();

      if (!Array.isArray(input.redirectUris) || input.redirectUris.length === 0) {
        throw new ValidationError("At least one redirect_uri is required");
      }
      const canonicalUris: string[] = [];
      for (const rawUri of input.redirectUris) {
        const trimmed = rawUri.trim();
        let parsed: URL;
        try {
          parsed = new URL(trimmed);
        } catch {
          throw new ValidationError(`Invalid redirect_uri: ${rawUri}`);
        }
        if (parsed.username || parsed.password) {
          throw new ValidationError(`redirect_uri must not contain userinfo: ${rawUri}`);
        }
        if (parsed.hash) {
          throw new ValidationError(`redirect_uri must not contain a fragment: ${rawUri}`);
        }
        const isLoopback = parsed.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
        if (parsed.protocol !== "https:" && !isLoopback) {
          throw new ValidationError(`redirect_uri must be https (or http://localhost for dev): ${rawUri}`);
        }
        // Canonical form — matches apps/auth's comparableRedirect output so the
        // allowlist check at /authorize and the equality check at /exchange see
        // byte-identical strings.
        canonicalUris.push(`${parsed.origin}${parsed.pathname}${parsed.search}`);
      }

      if (input.type !== "public" && input.type !== "confidential") {
        throw new ValidationError("type must be 'public' or 'confidential'");
      }

      if (!input.name || input.name.trim().length === 0) {
        throw new ValidationError("name is required");
      }

      const clientId = randomToken("pk_oauth");
      const clientSecret = input.type === "confidential" ? randomToken("sk_oauth") : undefined;
      const clientSecretHash = clientSecret ? await bcrypt.hash(clientSecret, 10) : null;

      const [inserted] = await dbAdmin
        .insert(oauthClients)
        .values({
          orgId,
          clientId,
          clientSecretHash,
          type: input.type,
          redirectUris: canonicalUris,
          name: input.name.trim(),
          requiresShortSession: input.requiresShortSession ?? false,
        })
        .returning({
          id: oauthClients.id,
          clientId: oauthClients.clientId,
          name: oauthClients.name,
          type: oauthClients.type,
          redirectUris: oauthClients.redirectUris,
          requiresShortSession: oauthClients.requiresShortSession,
          createdAt: oauthClients.createdAt,
          lastUsedAt: oauthClients.lastUsedAt,
        });

      if (!inserted) {
        throw new Error("Failed to register OAuth client");
      }

      return {
        client: { ...inserted, type: inserted.type as "public" | "confidential" },
        clientSecret,
      };
    },
    { action: "createOAuthClient" },
  );
}

/**
 * Soft-deletes an OAuth client for the admin's org by stamping `revokedAt`.
 * Cross-org revoke attempts are scoped out by the `orgId` filter — they
 * silently no-op rather than 403, mirroring how a missing record would.
 */
export async function revokeOAuthClient(clientId: string) {
  return withErrorHandling(
    async (): Promise<{ revoked: true }> => {
      const { orgId } = await requireAdminContext();
      await dbAdmin
        .update(oauthClients)
        .set({ revokedAt: new Date().toISOString() })
        .where(and(eq(oauthClients.clientId, clientId), eq(oauthClients.orgId, orgId)));
      return { revoked: true };
    },
    { action: "revokeOAuthClient" },
  );
}
