import type { DbSchema } from "@playa-os/db/client";
import { givebutterIntegrations, givebutterTierMappings } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { createGivebutterClient } from "@playa-os/portal-infra/integrations/givebutter/client";
import { asc, eq } from "drizzle-orm";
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

// Guard for a non-numeric campaign/discount id before it reaches the client as `Number(...) → NaN`.
// `not_found` (→ 404 at the route) rather than a 500, since a bad id is a client/config error.
const INVALID_CAMPAIGN = { ok: false as const, code: "not_found" as const, error: "Invalid Givebutter campaign id" };

async function withActiveGivebutterApiKey<T>(
  input: { db: Db; orgId: string },
  action: string,
  operation: (apiKey: string) => Promise<T>,
): Promise<GbResult<T>> {
  const { db, orgId } = input;
  try {
    const apiKey = await getApiKey(db, orgId);
    if (!apiKey) return { ok: false, code: "not_found", error: "Givebutter integration not configured or inactive" };
    return { ok: true, value: await operation(apiKey) };
  } catch (err) {
    return mapError(err, action, orgId);
  }
}

export async function listCampaignsForOrg(input: { db: Db; orgId: string }): Promise<GbResult<unknown[]>> {
  return withActiveGivebutterApiKey(input, "givebutter/listCampaigns", async (apiKey) => {
    const result = await createGivebutterClient({ apiKey }).campaigns.list();
    return result.data;
  });
}

/** Givebutter discount-code types (official API: percent | fixed). */
export type GivebutterDiscountType = "percent" | "fixed";

/** Minimal shape of a Givebutter discount-code object (see docs.givebutter.com). */
export interface GivebutterDiscountCode {
  id: number;
  campaign_id: string;
  code: string;
  type: GivebutterDiscountType;
  amount: number;
}

/**
 * Create a discount code in Givebutter (PLA-937). Body matches the official API —
 * `POST /v1/campaigns/{campaign}/discount-codes` with `{ code, value, type, expirationDate? }`.
 * `value` is a percentage for `type: "percent"` and a monetary amount for `type: "fixed"`.
 */
export async function createDiscountCodeForOrg(input: {
  db: Db;
  orgId: string;
  campaignId: string;
  code: string;
  value: number;
  type: GivebutterDiscountType;
  expirationDate?: string;
  // NB: the create response may omit `id` (Givebutter returns only code/value/type/expiration), so
  // the result is a Partial — callers resolve the id via a follow-up list when it's absent.
}): Promise<GbResult<Partial<GivebutterDiscountCode>>> {
  const { db, orgId, campaignId, code, value, type, expirationDate } = input;
  if (!campaignId || !Number.isFinite(Number(campaignId))) return INVALID_CAMPAIGN;
  return withActiveGivebutterApiKey({ db, orgId }, "givebutter/createDiscountCode", async (apiKey) => {
    const body: Record<string, unknown> = { code, value, type };
    if (expirationDate) body.expirationDate = expirationDate;
    const result = await createGivebutterClient({ apiKey }).campaigns.discountCodes.create<
      Partial<GivebutterDiscountCode>
    >(Number(campaignId), body);
    // Create returns { data | discount } depending on the endpoint; normalize both.
    return ((result as { data?: Partial<GivebutterDiscountCode> }).data ??
      (result as unknown as { discount: Partial<GivebutterDiscountCode> }).discount ??
      {}) as Partial<GivebutterDiscountCode>;
  });
}

/** Delete (revoke) a discount code in Givebutter — `DELETE /v1/campaigns/{campaign}/discount-codes/{id}`. */
export async function deleteDiscountCodeForOrg(input: {
  db: Db;
  orgId: string;
  campaignId: string;
  discountCodeId: string | number;
}): Promise<GbResult<void>> {
  const { db, orgId, campaignId, discountCodeId } = input;
  if (
    !campaignId ||
    !discountCodeId ||
    !Number.isFinite(Number(campaignId)) ||
    !Number.isFinite(Number(discountCodeId))
  )
    return INVALID_CAMPAIGN;
  return withActiveGivebutterApiKey({ db, orgId }, "givebutter/deleteDiscountCode", async (apiKey) => {
    await createGivebutterClient({ apiKey }).campaigns.discountCodes.delete(Number(campaignId), Number(discountCodeId));
  });
}

export async function listDiscountCodesForOrg(input: {
  db: Db;
  orgId: string;
  campaignId: string;
}): Promise<GbResult<GivebutterDiscountCode[]>> {
  const { db, orgId, campaignId } = input;
  if (!campaignId || !Number.isFinite(Number(campaignId))) return INVALID_CAMPAIGN;
  return withActiveGivebutterApiKey({ db, orgId }, "givebutter/listDiscountCodes", async (apiKey) => {
    const client = createGivebutterClient({ apiKey });
    const id = Number(campaignId);
    // Paginate: an org can accumulate more discount codes than one page. A partial list would make
    // the reconcile (PLA-938) treat later-page codes as missing and re-create them as duplicates.
    const all: GivebutterDiscountCode[] = [];
    const MAX_PAGES = 100; // hard bound so a malformed/looping `meta` can't page forever
    let completed = false;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const result = await client.campaigns.discountCodes.list<GivebutterDiscountCode>(id, page);
      all.push(...result.data);
      // Coerce in case the API returns numeric strings; a missing/non-numeric last_page → stop.
      const lastPage = Number(result.meta?.last_page);
      if (!Number.isFinite(lastPage) || Number(result.meta?.current_page) >= lastPage) {
        completed = true;
        break;
      }
    }
    // Fail loud rather than return a partial list — reconcile would treat unseen later-page codes as
    // missing and re-create them as duplicates.
    if (!completed) throw new Error(`Givebutter discount-code list exceeded ${MAX_PAGES} pages for campaign ${id}`);
    return all;
  });
}

/**
 * Resolve the org's Givebutter dues campaign (PLA-939 decision: reuse the existing
 * `givebutter_tier_mappings.campaign_id`, which admins already configure per fee tier).
 * Returns the earliest-mapped campaign id, or `null` when the org has no tier mappings
 * (→ scholarships stay local-only, no Givebutter code). Orgs run a single dues campaign in
 * practice; if multiple distinct campaigns are mapped this takes the first and logs.
 */
export async function resolveDuesCampaignId(db: Db, orgId: string): Promise<string | null> {
  const rows = await db.query.givebutterTierMappings.findMany({
    where: eq(givebutterTierMappings.orgId, orgId),
    columns: { campaignId: true },
    orderBy: [asc(givebutterTierMappings.createdAt)],
  });
  if (rows.length === 0) return null;
  const distinct = [...new Set(rows.map((r) => r.campaignId))];
  if (distinct.length > 1) {
    logError(new Error("Multiple Givebutter campaigns mapped; using the first for scholarship codes"), {
      action: "givebutter/resolveDuesCampaignId",
      extra: { orgId, campaigns: distinct },
    });
  }
  return distinct[0] ?? null;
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
  return withActiveGivebutterApiKey({ db, orgId }, "givebutter/createTicket", async (apiKey) => {
    const result = await createGivebutterClient({ apiKey }).campaigns.tickets.create(campaignId, ticketData);
    return (result as { data: unknown }).data;
  });
}
