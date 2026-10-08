import { dbAdmin } from "@playa-os/db/client";
import { campSettings, feeTiers, givebutterTierMappings } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { GivebutterClient } from "../givebutter/client";
import { getGivebutterSecrets } from "../givebutter/credentials";
import { getActiveYear } from "../queries/active-year";
import { SettingsError } from "./admin";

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
    })
    .strict(),
]);
async function provider(orgId: string) {
  const secrets = await getGivebutterSecrets(orgId);
  if (!secrets) throw new SettingsError("conflict", "Givebutter integration not configured or inactive");
  return new GivebutterClient(secrets.apiKey);
}
export async function getAdminGivebutterCatalog(orgId: string) {
  const active = await getActiveYear(orgId);
  if (!active) throw new SettingsError("conflict", "No active camp year");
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
        eq(feeTiers.year, active.year),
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
export async function updateAdminGivebutterCatalog(orgId: string, operation: z.infer<typeof catalogOperationSchema>) {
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
  const active = await getActiveYear(orgId);
  if (!active) throw new SettingsError("conflict", "No active camp year");
  const tiers = await dbAdmin
    .select({ id: feeTiers.id })
    .from(feeTiers)
    .where(
      and(
        eq(feeTiers.orgId, orgId),
        eq(feeTiers.year, active.year),
        eq(feeTiers.name, "base_dues"),
        eq(feeTiers.isActive, true),
      ),
    );
  if (tiers.length !== 1)
    throw new SettingsError("conflict", "Configure exactly one active Base Dues fee tier for the current camp year");
  await dbAdmin
    .insert(givebutterTierMappings)
    .values({
      orgId,
      feeTierId: tiers[0].id,
      campaignId: String(operation.campaignId),
      itemId: String(operation.itemId),
    })
    .onConflictDoUpdate({
      target: [givebutterTierMappings.orgId, givebutterTierMappings.feeTierId],
      set: {
        campaignId: String(operation.campaignId),
        itemId: String(operation.itemId),
        updatedAt: new Date().toISOString(),
      },
    });
  return { success: true };
}
