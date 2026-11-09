import { dbAdmin } from "@playa-os/db/client";
import { campSettings, feeTiers, givebutterTierMappings } from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";

import { GivebutterClient } from "../givebutter/client";
import { getGivebutterSecrets } from "../givebutter/credentials";
import { eventScopeFields } from "../org/event-scope-fields";
import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import type { PaymentReadScope } from "../payments/read-scope";
import { feeTierScope, SettingsError } from "./admin";

const CACHE_KEY = "givebutter_catalog_cache";
const cacheSchema = z.object({
  campaigns: z.array(z.object({ id: z.number(), title: z.string(), status: z.string(), lastSyncedAt: z.string() })),
  items: z.array(
    z.object({ id: z.number(), campaignId: z.number(), name: z.string(), price: z.number(), active: z.boolean() }),
  ),
});
export const catalogOperationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("sync") }).strict(),
  z
    .object({
      action: z.literal("set_active_tier"),
      tier: z.literal("base_dues"),
      campaignId: z.number().int().positive().safe(),
      itemId: z.number().int().positive().safe(),
      ...eventScopeFields,
    })
    .strict(),
]);
async function provider(orgId: string) {
  const secrets = await getGivebutterSecrets(orgId);
  if (!secrets) throw new SettingsError("conflict", "Givebutter integration not configured or inactive");
  return new GivebutterClient(secrets.apiKey);
}
/**
 * The org-wide cached catalog plus the Base Dues provider item mapped for `scope` (ADR-132): the
 * event's own active `base_dues` tier, or the year's annual one.
 */
export async function getAdminGivebutterCatalog(orgId: string, scope: PaymentReadScope) {
  const cached = await dbAdmin.query.campSettings.findFirst({
    where: and(eq(campSettings.orgId, orgId), eq(campSettings.key, CACHE_KEY)),
  });
  let catalog: z.infer<typeof cacheSchema> = { campaigns: [], items: [] };
  if (cached) {
    catalog = cacheSchema.parse(JSON.parse(cached.value));
  }
  const [mapping] = await dbAdmin
    .select({ campaignId: givebutterTierMappings.campaignId, itemId: givebutterTierMappings.itemId })
    .from(givebutterTierMappings)
    .innerJoin(feeTiers, and(eq(feeTiers.id, givebutterTierMappings.feeTierId), eq(feeTiers.orgId, orgId)))
    .where(
      and(
        eq(givebutterTierMappings.orgId, orgId),
        feeTierScope(scope),
        eq(feeTiers.name, "base_dues"),
        eq(feeTiers.isActive, true),
      ),
    );
  return {
    ...catalog,
    activeTier: mapping?.itemId
      ? { tier: "base_dues" as const, campaignId: Number(mapping.campaignId), itemId: Number(mapping.itemId) }
      : null,
  };
}
/** `sync` refreshes the org-wide cache; `set_active_tier` maps the provider item onto the Base Dues tier in `scope`. */
export async function updateAdminGivebutterCatalog(
  orgId: string,
  operation: z.infer<typeof catalogOperationSchema>,
  scope?: PaymentReadScope,
) {
  const client = await provider(orgId);
  const campaigns = await client.getCatalogCampaigns();
  if (operation.action === "sync") {
    const syncedAt = new Date().toISOString();
    const items = [];
    for (const campaign of campaigns) {
      items.push(...(await client.getCampaignTicketItems(String(campaign.id))));
    }
    const value = JSON.stringify({
      campaigns: campaigns.map((row) => ({
        id: Number(row.id),
        title: row.title,
        status: row.status ?? (row.is_active === true ? "active" : "inactive"),
        lastSyncedAt: syncedAt,
      })),
      items: items.map((row) => ({
        id: row.id,
        campaignId: row.campaign_id,
        name: row.name,
        price: row.price,
        active: row.active,
      })),
    });
    cacheSchema.parse(JSON.parse(value));
    await dbAdmin
      .insert(campSettings)
      .values({ orgId, key: CACHE_KEY, value, updatedAt: syncedAt })
      .onConflictDoUpdate({ target: [campSettings.orgId, campSettings.key], set: { value, updatedAt: syncedAt } });
    return { campaigns: campaigns.length, items: items.length };
  }
  const campaign = campaigns.find((row) => Number(row.id) === operation.campaignId);
  if (!campaign || (campaign.status !== "active" && campaign.is_active !== true))
    throw new SettingsError("conflict", "Campaign is no longer active in Givebutter; re-run catalog sync");
  const items = await client.getCampaignTicketItems(String(operation.campaignId));
  if (!items.some((row) => row.id === operation.itemId && row.campaign_id === operation.campaignId && row.active))
    throw new SettingsError("conflict", "Selected item is missing or inactive in this campaign");
  if (!scope) throw new ValidationError("Selecting a tier needs a resolved event or year");
  const campaignId = String(operation.campaignId);
  await dbAdmin.transaction(async (tx) => {
    // Lock order (event-row-lock-order.md): org KEY SHARE first, because the mapping insert's
    // `org_id` foreign key takes it late otherwise; then the tier's event FOR SHARE before the insert,
    // so an archive cannot land between the check and the mapping (ADR-132, playa-0i3qp.11.2.42).
    await lockOrgKeyShare(tx, orgId);
    // Serialize mappings onto one campaign so two saves cannot both pass the check below.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`givebutter-campaign:${orgId}:${campaignId}`}, 0))`,
    );
    const tiers = await tx
      .select({ id: feeTiers.id, eventId: feeTiers.eventId })
      .from(feeTiers)
      .where(
        and(
          eq(feeTiers.orgId, orgId),
          feeTierScope(scope),
          eq(feeTiers.name, "base_dues"),
          eq(feeTiers.isActive, true),
        ),
      );
    const [tier] = tiers;
    if (tiers.length !== 1 || !tier)
      throw new SettingsError(
        "conflict",
        scope.eventId
          ? "Configure exactly one active Base Dues fee tier for this event"
          : "Configure exactly one active Base Dues fee tier for this camp year",
      );
    await assertEventWritable(tx, orgId, tier.eventId);
    await assertCampaignAttributable(tx, orgId, campaignId, tier);
    await tx
      .insert(givebutterTierMappings)
      .values({ orgId, feeTierId: tier.id, campaignId, itemId: String(operation.itemId) })
      .onConflictDoUpdate({
        target: [givebutterTierMappings.orgId, givebutterTierMappings.feeTierId],
        set: { campaignId, itemId: String(operation.itemId), updatedAt: new Date().toISOString() },
      });
  });
  return { success: true };
}

type Tx = Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0];

/**
 * Givebutter payments are attributed by campaign alone (`resolveGivebutterCampaignAttribution`), so
 * every tier mapped onto one campaign must share one ledger: the same event, or annual dues. A
 * campaign shared by two events, or by an event and annual dues, would leave its payments
 * unresolved, with no event or year credit and no activation. Annual tiers of different years may
 * share a campaign, as before.
 */
async function assertCampaignAttributable(
  tx: Tx,
  orgId: string,
  campaignId: string,
  tier: { id: string; eventId: string | null },
) {
  const others = await tx
    .select({ eventId: feeTiers.eventId })
    .from(givebutterTierMappings)
    .innerJoin(
      feeTiers,
      and(eq(feeTiers.orgId, givebutterTierMappings.orgId), eq(feeTiers.id, givebutterTierMappings.feeTierId)),
    )
    .where(
      and(
        eq(givebutterTierMappings.orgId, orgId),
        eq(givebutterTierMappings.campaignId, campaignId),
        ne(givebutterTierMappings.feeTierId, tier.id),
      ),
    );
  const clash = others.find((other) => other.eventId !== tier.eventId);
  if (!clash) return;
  throw new SettingsError(
    "conflict",
    clash.eventId === null
      ? "This Givebutter campaign already collects annual dues; use a separate campaign for each event"
      : "This Givebutter campaign already collects another event's dues; use a separate campaign for each event and for annual dues",
  );
}
