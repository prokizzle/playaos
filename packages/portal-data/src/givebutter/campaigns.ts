import type { DbSchema } from "@playa-os/db/client";
import { givebutterIntegrations } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { createGivebutterClient } from "@playa-os/portal-infra/integrations/givebutter/client";
import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

type Db = PostgresJsDatabase<DbSchema>;

type GbResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: "not_found" | "integration_inactive" | "internal"; error: string };

async function getApiKey(db: Db, orgId: string): Promise<string | null> {
  const row = await db.query.givebutterIntegrations.findFirst({
    where: eq(givebutterIntegrations.orgId, orgId),
    columns: { apiKey: true, isActive: true },
  });
  if (!row?.isActive) return null;
  return row.apiKey;
}

function mapError(err: unknown, action: string, orgId: string): Extract<GbResult<never>, { ok: false }> {
  logError(err, { action, extra: { orgId } });
  return { ok: false, code: "internal", error: "Givebutter API request failed" };
}

export async function listCampaignsForOrg(input: { db: Db; orgId: string }): Promise<GbResult<unknown[]>> {
  const { db, orgId } = input;
  try {
    const apiKey = await getApiKey(db, orgId);
    if (!apiKey) return { ok: false, code: "not_found", error: "Givebutter integration not configured or inactive" };
    const result = await createGivebutterClient({ apiKey }).campaigns.list();
    return { ok: true, value: result.data };
  } catch (err) {
    return mapError(err, "givebutter/listCampaigns", orgId);
  }
}

export async function createDiscountCodeForOrg(input: {
  db: Db;
  orgId: string;
  campaignId: number;
  code: string;
  type: string;
  amount: number;
  active?: boolean;
}): Promise<GbResult<unknown>> {
  const { db, orgId, campaignId, ...codeData } = input;
  try {
    const apiKey = await getApiKey(db, orgId);
    if (!apiKey) return { ok: false, code: "not_found", error: "Givebutter integration not configured or inactive" };
    const result = await createGivebutterClient({ apiKey }).campaigns.discountCodes.create(campaignId, codeData);
    return { ok: true, value: (result as { data: unknown }).data };
  } catch (err) {
    return mapError(err, "givebutter/createDiscountCode", orgId);
  }
}

export async function listDiscountCodesForOrg(input: {
  db: Db;
  orgId: string;
  campaignId: number;
}): Promise<GbResult<unknown[]>> {
  const { db, orgId, campaignId } = input;
  try {
    const apiKey = await getApiKey(db, orgId);
    if (!apiKey) return { ok: false, code: "not_found", error: "Givebutter integration not configured or inactive" };
    const result = await createGivebutterClient({ apiKey }).campaigns.discountCodes.list(campaignId);
    return { ok: true, value: result.data };
  } catch (err) {
    return mapError(err, "givebutter/listDiscountCodes", orgId);
  }
}

export async function createTicketForOrg(input: {
  db: Db;
  orgId: string;
  campaignId: number;
  name: string;
  price: number;
  totalQuantity?: number;
}): Promise<GbResult<unknown>> {
  const { db, orgId, campaignId, ...ticketData } = input;
  try {
    const apiKey = await getApiKey(db, orgId);
    if (!apiKey) return { ok: false, code: "not_found", error: "Givebutter integration not configured or inactive" };
    const result = await createGivebutterClient({ apiKey }).campaigns.tickets.create(campaignId, ticketData);
    return { ok: true, value: (result as { data: unknown }).data };
  } catch (err) {
    return mapError(err, "givebutter/createTicket", orgId);
  }
}
