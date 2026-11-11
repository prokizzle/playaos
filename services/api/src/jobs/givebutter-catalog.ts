import { getCampYearEvents } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { campSettings, givebutterIntegrations } from "@playa-os/db/schema";
import {
  getAdminGivebutterCatalog,
  updateAdminGivebutterCatalog,
} from "@playa-os/portal-data/settings/givebutter-catalog-admin";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, sql } from "drizzle-orm";

import { requireConfiguredCampYear } from "../lib/event-scope";

/**
 * Waffles `givebutter-catalog-sync` / `givebutter-tier-drift-check` crons on the ADR-089 Node path.
 * Both walk every camp with an active Givebutter integration and stop starting camps at `deadlineAt`.
 * Camps are walked stalest-first by a per-camp `camp_settings` timestamp, so camps a run skips at the
 * deadline lead the next run instead of being starved by an arbitrary scan order.
 */

/**
 * Stamped after each catalog sync attempt, success or failure. Ordering by the cache row's `updated_at`
 * (stamped only on success) would put a persistently failing camp first on every run, letting slow
 * failures burn the deadline before healthy camps are reached.
 */
export const CATALOG_ATTEMPTED_KEY = "givebutter_catalog_attempted_at";
/** Stamped after each drift check, success or failure, so the drift walk rotates through every camp. */
export const TIER_DRIFT_CHECKED_KEY = "givebutter_tier_drift_checked_at";

/** Waffles' drift threshold: a catalog older than this no longer proves the Base Dues campaign is live. */
export const CATALOG_STALE_MS = 48 * 60 * 60 * 1000;

interface RunOptions {
  deadlineAt: number;
  /** Injected for tests. */
  nowMs?: number;
}

/** Active camps, least recently stamped under `stampKey` first (never-stamped camps lead). */
async function activeGivebutterOrgs(stampKey: string): Promise<string[]> {
  const rows = await dbAdmin
    .select({ orgId: givebutterIntegrations.orgId })
    .from(givebutterIntegrations)
    .leftJoin(campSettings, and(eq(campSettings.orgId, givebutterIntegrations.orgId), eq(campSettings.key, stampKey)))
    .where(eq(givebutterIntegrations.isActive, true))
    .orderBy(sql`${campSettings.updatedAt} asc nulls first`, asc(givebutterIntegrations.orgId));
  return rows.map((row) => row.orgId);
}

async function stampWalked(orgId: string, key: string, action: string) {
  const now = new Date().toISOString();
  try {
    await dbAdmin
      .insert(campSettings)
      .values({ orgId, key, value: now, updatedAt: now })
      .onConflictDoUpdate({ target: [campSettings.orgId, campSettings.key], set: { value: now, updatedAt: now } });
  } catch (error) {
    logError(error, { action, extra: { orgId } });
  }
}

export interface CatalogSyncStats {
  orgs: number;
  synced: number;
  orgErrors: number;
  deadlineHit: boolean;
}

export async function runGivebutterCatalogSync({ deadlineAt }: RunOptions): Promise<CatalogSyncStats> {
  const orgIds = await activeGivebutterOrgs(CATALOG_ATTEMPTED_KEY);
  const stats: CatalogSyncStats = { orgs: orgIds.length, synced: 0, orgErrors: 0, deadlineHit: false };
  for (const orgId of orgIds) {
    if (Date.now() >= deadlineAt) {
      stats.deadlineHit = true;
      break;
    }
    try {
      await updateAdminGivebutterCatalog(orgId, { action: "sync" });
      stats.synced++;
    } catch (error) {
      stats.orgErrors++;
      logError(error, { action: "cron:givebutter-catalog-sync", extra: { orgId } });
    } finally {
      await stampWalked(orgId, CATALOG_ATTEMPTED_KEY, "cron:givebutter-catalog-sync.stamp");
    }
  }
  return stats;
}

export type TierDriftKind = "no_tier_configured" | "campaign_inactive" | "item_inactive" | "catalog_stale";

export interface TierDriftFinding {
  orgId: string;
  /** The configured camp year checked. */
  year: number;
  /** The event whose tier drifted; absent for the annual tier of a year without events. */
  eventId?: string;
  kind: TierDriftKind;
  message: string;
  campaignId?: number;
  itemId?: number;
}

export interface TierDriftStats {
  orgs: number;
  checked: number;
  orgErrors: number;
  deadlineHit: boolean;
  findings: TierDriftFinding[];
}

type DriftScope = { year: number; eventId?: string };

/**
 * Every finance scope of the camp's configured year: one per event of the year, or the annual
 * scope when the year has no events (ADR-132). Never an implicit scope, which fails as soon as
 * the year has two events.
 */
async function configuredYearScopes(orgId: string): Promise<DriftScope[]> {
  const year = await requireConfiguredCampYear(orgId);
  const events = await getCampYearEvents(orgId, year);
  return events.length > 0 ? events.map((event) => ({ year, eventId: event.id })) : [{ year }];
}

/** The drift finding for one scope's Base Dues tier, or null when its campaign, item and catalog are healthy. */
async function scopeDrift(orgId: string, scope: DriftScope, now: number): Promise<TierDriftFinding | null> {
  const catalog = await getAdminGivebutterCatalog(orgId, scope);
  const finding = (kind: TierDriftKind, message: string, ids = {}): TierDriftFinding => ({
    orgId,
    ...scope,
    kind,
    message,
    ...ids,
  });
  const tier = catalog.activeTier;
  if (!tier) return finding("no_tier_configured", "No active Base Dues tier configured");
  const ids = { campaignId: tier.campaignId, itemId: tier.itemId };
  const campaign = catalog.campaigns.find((row) => row.id === tier.campaignId);
  const item = catalog.items.find((row) => row.id === tier.itemId && row.campaignId === tier.campaignId);
  const syncedAt = campaign ? Date.parse(campaign.lastSyncedAt) : Number.NaN;
  if (campaign?.status !== "active") return finding("campaign_inactive", "Base Dues campaign is not active", ids);
  if (!item?.active) return finding("item_inactive", "Base Dues item is missing or inactive", ids);
  if (!(now - syncedAt <= CATALOG_STALE_MS))
    return finding("catalog_stale", "Givebutter catalog is more than 48h old", ids);
  return null;
}

/**
 * Compares the Base Dues tier mapping of every event of each camp's configured year (or its annual
 * tier when the year has none) with the cached catalog; the job reports findings to Sentry.
 */
export async function runGivebutterTierDriftCheck({ deadlineAt, nowMs }: RunOptions): Promise<TierDriftStats> {
  const orgIds = await activeGivebutterOrgs(TIER_DRIFT_CHECKED_KEY);
  const stats: TierDriftStats = { orgs: orgIds.length, checked: 0, orgErrors: 0, deadlineHit: false, findings: [] };
  const now = nowMs ?? Date.now();
  for (const orgId of orgIds) {
    if (Date.now() >= deadlineAt) {
      stats.deadlineHit = true;
      break;
    }
    try {
      const findings: TierDriftFinding[] = [];
      for (const scope of await configuredYearScopes(orgId)) {
        const finding = await scopeDrift(orgId, scope, now);
        if (finding) findings.push(finding);
      }
      stats.checked++;
      stats.findings.push(...findings);
    } catch (error) {
      stats.orgErrors++;
      logError(error, { action: "cron:givebutter-tier-drift-check", extra: { orgId } });
    } finally {
      await stampWalked(orgId, TIER_DRIFT_CHECKED_KEY, "cron:givebutter-tier-drift-check.stamp");
    }
  }
  return stats;
}
