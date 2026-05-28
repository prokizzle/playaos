"use server";

import { dbAdmin, outboundWebhookDeliveries, outboundWebhookEndpoints } from "@playa-os/db";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, desc, eq } from "drizzle-orm";

import { randomBytes } from "node:crypto";

export interface WebhookEndpointListItem {
  id: string;
  url: string;
  eventFilters: string[];
  isActive: boolean;
  consecutiveFailures: number;
  createdAt: string | null;
  lastDeliveryAt: string | null;
}

export interface CreateWebhookEndpointInput {
  url: string;
  eventFilters: string[];
  isActive?: boolean;
}

export interface UpdateWebhookEndpointInput {
  id: string;
  url: string;
  eventFilters: string[];
  isActive: boolean;
}

export interface CreateWebhookEndpointResult {
  endpoint: WebhookEndpointListItem;
  /** The signing secret. Shown ONCE at creation; only the stored value can verify deliveries. */
  secret: string;
}

export interface RotateWebhookSecretResult {
  /** The new signing secret. Shown ONCE; the previous secret is now invalid. */
  secret: string;
}

export interface WebhookDeliveryListItem {
  id: string;
  eventType: string;
  status: string;
  attempts: number;
  lastError: string | null;
  createdAt: string | null;
  deliveredAt: string | null;
}

function generateSecret(): string {
  return `whsec_${randomBytes(32).toString("base64url")}`;
}

/**
 * Validates and canonicalizes a webhook endpoint URL. Endpoints MUST be https —
 * the DB also enforces this via a CHECK constraint, but we reject early with a
 * readable message rather than surfacing a raw constraint violation.
 */
function validateUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ValidationError(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "https:") {
    throw new ValidationError(`Webhook URL must be https: ${rawUrl}`);
  }
  return trimmed;
}

/** Drops blanks and de-dupes event filters. An empty array means "all events". */
function normalizeEventFilters(filters: string[]): string[] {
  if (!Array.isArray(filters)) {
    throw new ValidationError("event_filters must be an array");
  }
  return Array.from(new Set(filters.map((f) => f.trim()).filter((f) => f.length > 0)));
}

/**
 * Returns the org's outbound webhook endpoints for the admin → settings →
 * integrations → webhooks page. The signing `secret` column is never selected.
 */
export async function listWebhookEndpoints() {
  return withErrorHandling(
    async (): Promise<WebhookEndpointListItem[]> => {
      const { orgId } = await requireAdminContext();
      return dbAdmin.query.outboundWebhookEndpoints.findMany({
        columns: {
          id: true,
          url: true,
          eventFilters: true,
          isActive: true,
          consecutiveFailures: true,
          createdAt: true,
          lastDeliveryAt: true,
        },
        where: eq(outboundWebhookEndpoints.orgId, orgId),
        orderBy: desc(outboundWebhookEndpoints.createdAt),
      });
    },
    { action: "listWebhookEndpoints" },
  );
}

/**
 * Creates an outbound webhook endpoint for the admin's org. Generates a signing
 * secret server-side and returns it ONCE so the UI can display it; the secret is
 * persisted and not shown again (rotate to issue a new one).
 */
export async function createWebhookEndpoint(input: CreateWebhookEndpointInput) {
  return withErrorHandling(
    async (): Promise<CreateWebhookEndpointResult> => {
      const { orgId } = await requireAdminContext();

      const url = validateUrl(input.url);
      const eventFilters = normalizeEventFilters(input.eventFilters);
      const secret = generateSecret();

      const [inserted] = await dbAdmin
        .insert(outboundWebhookEndpoints)
        .values({
          orgId,
          url,
          secret,
          eventFilters,
          isActive: input.isActive ?? true,
        })
        .returning({
          id: outboundWebhookEndpoints.id,
          url: outboundWebhookEndpoints.url,
          eventFilters: outboundWebhookEndpoints.eventFilters,
          isActive: outboundWebhookEndpoints.isActive,
          consecutiveFailures: outboundWebhookEndpoints.consecutiveFailures,
          createdAt: outboundWebhookEndpoints.createdAt,
          lastDeliveryAt: outboundWebhookEndpoints.lastDeliveryAt,
        });

      if (!inserted) {
        throw new Error("Failed to create webhook endpoint");
      }

      invalidate.settingsIntegrations();
      return { endpoint: inserted, secret };
    },
    { action: "createWebhookEndpoint" },
  );
}

/**
 * Updates an endpoint's url / event filters / active flag. Scoped to the admin's
 * org — a mismatched id raises NotFoundError rather than mutating another tenant.
 */
export async function updateWebhookEndpoint(input: UpdateWebhookEndpointInput) {
  return withErrorHandling(
    async (): Promise<WebhookEndpointListItem> => {
      const { orgId } = await requireAdminContext();

      const url = validateUrl(input.url);
      const eventFilters = normalizeEventFilters(input.eventFilters);

      const [updated] = await dbAdmin
        .update(outboundWebhookEndpoints)
        .set({
          url,
          eventFilters,
          isActive: input.isActive,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(outboundWebhookEndpoints.id, input.id), eq(outboundWebhookEndpoints.orgId, orgId)))
        .returning({
          id: outboundWebhookEndpoints.id,
          url: outboundWebhookEndpoints.url,
          eventFilters: outboundWebhookEndpoints.eventFilters,
          isActive: outboundWebhookEndpoints.isActive,
          consecutiveFailures: outboundWebhookEndpoints.consecutiveFailures,
          createdAt: outboundWebhookEndpoints.createdAt,
          lastDeliveryAt: outboundWebhookEndpoints.lastDeliveryAt,
        });

      if (!updated) {
        throw new NotFoundError("Webhook endpoint not found");
      }

      invalidate.settingsIntegrations();
      return updated;
    },
    { action: "updateWebhookEndpoint" },
  );
}

/**
 * Regenerates the signing secret for an endpoint and returns it ONCE. Existing
 * integrations must adopt the new secret to keep verifying deliveries.
 */
export async function rotateWebhookSecret(id: string) {
  return withErrorHandling(
    async (): Promise<RotateWebhookSecretResult> => {
      const { orgId } = await requireAdminContext();

      const secret = generateSecret();
      const [updated] = await dbAdmin
        .update(outboundWebhookEndpoints)
        .set({ secret, updatedAt: new Date().toISOString() })
        .where(and(eq(outboundWebhookEndpoints.id, id), eq(outboundWebhookEndpoints.orgId, orgId)))
        .returning({ id: outboundWebhookEndpoints.id });

      if (!updated) {
        throw new NotFoundError("Webhook endpoint not found");
      }

      invalidate.settingsIntegrations();
      return { secret };
    },
    { action: "rotateWebhookSecret" },
  );
}

/**
 * Deletes a webhook endpoint (and its deliveries via the FK cascade). Scoped to
 * the admin's org.
 */
export async function deleteWebhookEndpoint(id: string) {
  return withErrorHandling(
    async (): Promise<{ deleted: true }> => {
      const { orgId } = await requireAdminContext();
      await dbAdmin
        .delete(outboundWebhookEndpoints)
        .where(and(eq(outboundWebhookEndpoints.id, id), eq(outboundWebhookEndpoints.orgId, orgId)));
      invalidate.settingsIntegrations();
      return { deleted: true };
    },
    { action: "deleteWebhookEndpoint" },
  );
}

/**
 * Returns the most recent delivery attempts for an endpoint (newest first,
 * capped at 50). Read-only — the delivery pipeline (Slice 2) writes these rows.
 */
export async function listWebhookDeliveries(endpointId: string) {
  return withErrorHandling(
    async (): Promise<WebhookDeliveryListItem[]> => {
      const { orgId } = await requireAdminContext();
      return dbAdmin.query.outboundWebhookDeliveries.findMany({
        columns: {
          id: true,
          eventType: true,
          status: true,
          attempts: true,
          lastError: true,
          createdAt: true,
          deliveredAt: true,
        },
        where: and(eq(outboundWebhookDeliveries.endpointId, endpointId), eq(outboundWebhookDeliveries.orgId, orgId)),
        orderBy: desc(outboundWebhookDeliveries.createdAt),
        limit: 50,
      });
    },
    { action: "listWebhookDeliveries" },
  );
}
