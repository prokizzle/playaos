import "server-only";

import { dbAdmin, outboundWebhookDeliveries, outboundWebhookEndpoints } from "@playa-os/db";
import { and, desc, eq } from "drizzle-orm";

import { randomBytes } from "node:crypto";

export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(32).toString("base64url")}`;
}

/** https-only; throws on a non-https / unparseable URL. */
export function validateWebhookUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`Webhook URL must be https: ${rawUrl}`);
  }
  return trimmed;
}

export function normalizeEventFilters(filters: string[]): string[] {
  return Array.from(new Set(filters.map((f) => f.trim()).filter((f) => f.length > 0)));
}

const ENDPOINT_COLUMNS = {
  id: true,
  url: true,
  eventFilters: true,
  isActive: true,
  consecutiveFailures: true,
  createdAt: true,
  lastDeliveryAt: true,
} as const;

const ENDPOINT_RETURNING = {
  id: outboundWebhookEndpoints.id,
  url: outboundWebhookEndpoints.url,
  eventFilters: outboundWebhookEndpoints.eventFilters,
  isActive: outboundWebhookEndpoints.isActive,
  consecutiveFailures: outboundWebhookEndpoints.consecutiveFailures,
  createdAt: outboundWebhookEndpoints.createdAt,
  lastDeliveryAt: outboundWebhookEndpoints.lastDeliveryAt,
};

/** List endpoints (secret column is never selected). */
export async function listWebhooks(orgId: string) {
  return dbAdmin.query.outboundWebhookEndpoints.findMany({
    columns: ENDPOINT_COLUMNS,
    where: eq(outboundWebhookEndpoints.orgId, orgId),
    orderBy: desc(outboundWebhookEndpoints.createdAt),
  });
}

/** Recent delivery attempts (newest first, capped at 50). */
export async function listDeliveries(orgId: string, endpointId: string) {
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
}

/** Create an endpoint; returns the inserted row + the signing secret (caller shows it once). */
export async function createWebhook(orgId: string, url: string, eventFilters: string[], isActive: boolean) {
  const secret = generateWebhookSecret();
  const [inserted] = await dbAdmin
    .insert(outboundWebhookEndpoints)
    .values({ orgId, url, secret, eventFilters, isActive })
    .returning(ENDPOINT_RETURNING);
  if (!inserted) throw new Error("Failed to create webhook endpoint");
  return { endpoint: inserted, secret };
}

export async function updateWebhook(orgId: string, id: string, url: string, eventFilters: string[], isActive: boolean) {
  const [updated] = await dbAdmin
    .update(outboundWebhookEndpoints)
    .set({ url, eventFilters, isActive, updatedAt: new Date().toISOString() })
    .where(and(eq(outboundWebhookEndpoints.id, id), eq(outboundWebhookEndpoints.orgId, orgId)))
    .returning(ENDPOINT_RETURNING);
  if (!updated) throw new Error("not_found");
  return updated;
}

export async function rotateWebhookSecret(orgId: string, id: string): Promise<string> {
  const secret = generateWebhookSecret();
  const [updated] = await dbAdmin
    .update(outboundWebhookEndpoints)
    .set({ secret, updatedAt: new Date().toISOString() })
    .where(and(eq(outboundWebhookEndpoints.id, id), eq(outboundWebhookEndpoints.orgId, orgId)))
    .returning({ id: outboundWebhookEndpoints.id });
  if (!updated) throw new Error("not_found");
  return secret;
}

export async function deleteWebhook(orgId: string, id: string): Promise<void> {
  await dbAdmin
    .delete(outboundWebhookEndpoints)
    .where(and(eq(outboundWebhookEndpoints.id, id), eq(outboundWebhookEndpoints.orgId, orgId)));
}
