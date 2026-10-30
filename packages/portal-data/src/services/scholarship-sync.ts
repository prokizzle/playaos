/**
 * Scholarship <-> Discount Code sync helpers.
 *
 * Used by scholarship admin actions and the GiveButter webhook to keep a
 * scholarship's linked discount_code in sync (active/inactive, usage count,
 * discounts_applied row).
 *
 * Uses Drizzle for direct DB queries. Bypasses RLS — callers must verify auth
 * AND pass orgId so every UPDATE/INSERT is scoped to the caller's tenant.
 */

import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { discountCodes, discountsApplied, scholarships } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import {
  createDiscountCodeForOrg,
  deleteDiscountCodeForOrg,
  type GivebutterDiscountType,
  listDiscountCodesForOrg,
  resolveDuesCampaignId,
} from "../givebutter/campaigns";

/** Map a local discount_codes.discountType to a Givebutter type. `set_price` has no GB equivalent. */
function toGivebutterType(discountType: string): GivebutterDiscountType | null {
  if (discountType === "fixed") return "fixed";
  if (discountType === "percent") return "percent";
  return null;
}

/**
 * Push a local discount code to Givebutter and store the returned linkage (PLA-937). Idempotent-ish:
 * resolves the org's dues campaign (`givebutter_tier_mappings`), creates the GB code, and records
 * `givebutterDiscountCodeId` + `givebutterCampaignId` on the row so a later revoke can DELETE it.
 *
 * Returns `{ synced: false, reason }` (no throw) when Givebutter simply isn't usable for this org —
 * no campaign mapped, integration inactive, or an unsupported `set_price` type. Throws only on a real
 * Givebutter API failure so the caller can compensate (e.g. delete the just-created local code).
 */
export async function syncScholarshipCodeToGivebutter(
  discountCodeId: string,
  orgId: string,
): Promise<{ synced: boolean; reason?: string }> {
  const [code] = await dbAdmin
    .select({
      code: discountCodes.code,
      discountType: discountCodes.discountType,
      discountValue: discountCodes.discountValue,
      validUntil: discountCodes.validUntil,
      givebutterDiscountCodeId: discountCodes.givebutterDiscountCodeId,
    })
    .from(discountCodes)
    .where(and(eq(discountCodes.id, discountCodeId), eq(discountCodes.orgId, orgId)))
    .limit(1);
  if (!code) throw new Error(`discount_code ${discountCodeId} does not belong to org ${orgId}`);
  if (code.givebutterDiscountCodeId) return { synced: true }; // already linked

  const gbType = toGivebutterType(code.discountType);
  if (!gbType) {
    logError(new Error(`discount_code ${discountCodeId} type "${code.discountType}" has no Givebutter equivalent`), {
      action: "scholarship-sync/syncToGivebutter",
      extra: { orgId, discountCodeId },
    });
    return { synced: false, reason: "unsupported_type" };
  }

  const campaignId = await resolveDuesCampaignId(dbAdmin, orgId);
  if (!campaignId) return { synced: false, reason: "no_campaign" };

  const created = await createDiscountCodeForOrg({
    db: dbAdmin,
    orgId,
    campaignId,
    code: code.code,
    value: Number(code.discountValue),
    type: gbType,
    expirationDate: code.validUntil ?? undefined,
  });
  if (!created.ok) {
    if (created.code === "not_found" || created.code === "integration_inactive") {
      return { synced: false, reason: "not_configured" };
    }
    throw new Error(`Givebutter discount-code create failed: ${created.error}`);
  }

  // The create response omits the id (per the Givebutter API), so confirm it via list + match on
  // the (unique) code string.
  let gbId: number | null = created.value?.id ?? null;
  if (!gbId) {
    const list = await listDiscountCodesForOrg({ db: dbAdmin, orgId, campaignId });
    if (list.ok) gbId = list.value.find((c) => c.code === code.code)?.id ?? null;
  }
  if (!gbId) {
    // The code WAS created in Givebutter (and applies at checkout) — we just couldn't resolve its
    // id to store the link. Do NOT throw: throwing makes the caller roll back the local row while
    // the Givebutter code lives on, orphaned. Instead leave it unlinked and let the Slice-3 admin
    // refresh reconcile it by matching the code string. The scholarship stays usable meanwhile.
    logError(new Error("Givebutter discount code created but its id could not be resolved"), {
      action: "scholarship-sync/syncToGivebutter",
      extra: { orgId, discountCodeId, code: code.code },
    });
    return { synced: false, reason: "id_unresolved" };
  }

  await dbAdmin
    .update(discountCodes)
    .set({ givebutterDiscountCodeId: String(gbId), givebutterCampaignId: campaignId })
    .where(and(eq(discountCodes.id, discountCodeId), eq(discountCodes.orgId, orgId)));
  return { synced: true };
}

/**
 * Mark a discount code as used: deactivate it, bump usage count, and record
 * in discounts_applied.
 */
export async function syncDiscountCodeUsage(
  discountCodeId: string,
  userId: string,
  year: number | null,
  orgId: string,
  tx?: Tx,
  eventId?: string | null,
) {
  const client = tx ?? dbAdmin;
  // 0. Verify the discount code belongs to the caller's org BEFORE the
  // discounts_applied UPSERT. FK on discountsApplied.discountCodeId only
  // references discount_codes.id (not a composite (id, orgId) key), so
  // without this check a crafted call could otherwise create a
  // cross-tenant discounts_applied row when RLS is bypassed by the
  // admin client.
  const [code] = await client
    .select({ id: discountCodes.id })
    .from(discountCodes)
    .where(and(eq(discountCodes.id, discountCodeId), eq(discountCodes.orgId, orgId)))
    .limit(1);
  if (!code) {
    throw new Error(`discount_code ${discountCodeId} does not belong to org ${orgId}`);
  }

  // 1. Deactivate the code (scoped to this org).
  await deactivateDiscountCode(discountCodeId, orgId, tx);

  // 2. Increment usage count — scoped to (id, orgId) so a stray id collision
  // can't bump another tenant's discount code counter.
  await client
    .update(discountCodes)
    .set({ currentUses: sql`COALESCE(${discountCodes.currentUses}, 0) + 1` })
    .where(and(eq(discountCodes.id, discountCodeId), eq(discountCodes.orgId, orgId)));

  // 3. Upsert discounts_applied row.
  await client
    .insert(discountsApplied)
    .values({
      userId,
      year,
      eventId: eventId ?? null,
      discountCodeId,
      appliedAt: new Date().toISOString(),
      orgId,
    })
    .onConflictDoUpdate({
      target: eventId
        ? [discountsApplied.orgId, discountsApplied.eventId, discountsApplied.userId, discountsApplied.discountCodeId]
        : [discountsApplied.orgId, discountsApplied.userId, discountsApplied.year, discountsApplied.discountCodeId],
      targetWhere: eventId ? isNotNull(discountsApplied.eventId) : isNull(discountsApplied.eventId),
      set: {
        appliedAt: new Date().toISOString(),
      },
    });
}

/**
 * Deactivate a discount code (set is_active = false) and revoke it in Givebutter (PLA-937).
 * orgId required so the UPDATE can't affect another tenant's code if IDs collide.
 *
 * Givebutter has no soft-disable, so a linked code is revoked by DELETE. The local deactivate is
 * authoritative and always runs first; the Givebutter delete is best-effort (logged on failure) —
 * the Slice-3 admin refresh reconciles any code that fails to delete.
 */
export async function deactivateDiscountCode(discountCodeId: string, orgId: string, tx?: Tx) {
  const client = tx ?? dbAdmin;
  const [code] = await client
    .select({
      givebutterDiscountCodeId: discountCodes.givebutterDiscountCodeId,
      givebutterCampaignId: discountCodes.givebutterCampaignId,
    })
    .from(discountCodes)
    .where(and(eq(discountCodes.id, discountCodeId), eq(discountCodes.orgId, orgId)))
    .limit(1);

  await client
    .update(discountCodes)
    .set({ isActive: false })
    .where(and(eq(discountCodes.id, discountCodeId), eq(discountCodes.orgId, orgId)));

  if (code?.givebutterDiscountCodeId && code.givebutterCampaignId) {
    const result = await deleteDiscountCodeForOrg({
      db: dbAdmin,
      orgId,
      campaignId: code.givebutterCampaignId,
      discountCodeId: code.givebutterDiscountCodeId,
    });
    if (result.ok) {
      await client
        .update(discountCodes)
        .set({ givebutterDiscountCodeId: null, givebutterCampaignId: null })
        .where(and(eq(discountCodes.id, discountCodeId), eq(discountCodes.orgId, orgId)));
    } else {
      logError(new Error(`Givebutter discount-code delete failed: ${result.error}`), {
        action: "scholarship-sync/deactivate-gb",
        extra: { orgId, discountCodeId },
      });
    }
  }
}

/**
 * Reactivate a discount code (set is_active = true) and re-create it in Givebutter (PLA-937).
 * orgId required for the same cross-tenant safety as deactivate. Givebutter has no reactivate —
 * deactivate deletes the code — so this re-creates it. Best-effort: local reactivate stays
 * authoritative and the Givebutter re-create is logged (not thrown) on failure.
 */
export async function reactivateDiscountCode(discountCodeId: string, orgId: string, tx?: Tx, eventId?: string | null) {
  const client = tx ?? dbAdmin;
  await client
    .update(discountCodes)
    .set({ isActive: true })
    .where(and(eq(discountCodes.id, discountCodeId), eq(discountCodes.orgId, orgId)));

  if (!eventId) {
    try {
      await syncScholarshipCodeToGivebutter(discountCodeId, orgId);
    } catch (err) {
      logError(err, { action: "scholarship-sync/reactivate-gb", extra: { orgId, discountCodeId } });
    }
  }
}

export interface ScholarshipReconcileResult {
  /** Active scholarship codes present in Givebutter (linkage backfilled/corrected as needed). */
  matched: number;
  /** Active scholarship codes that were absent from Givebutter and re-created. */
  created: number;
  /** Givebutter discount codes in the dues campaign with no matching scholarship code (reported only). */
  orphansInGivebutter: number;
}

/**
 * Reconcile local scholarship discount codes against Givebutter (PLA-938). For each ACTIVE
 * scholarship-linked code: if Givebutter has a code with the same string, count it matched and
 * backfill/correct the stored link (heals the id_unresolved case from PLA-937); if Givebutter is
 * missing it, re-create it. Givebutter codes with no matching scholarship are reported (not deleted —
 * they may be non-scholarship promos). Returns counts for the admin refresh banner.
 */
export async function reconcileScholarshipCodes(orgId: string): Promise<ScholarshipReconcileResult> {
  const empty: ScholarshipReconcileResult = { matched: 0, created: 0, orphansInGivebutter: 0 };

  const campaignId = await resolveDuesCampaignId(dbAdmin, orgId);
  if (!campaignId) return empty;

  const gbResult = await listDiscountCodesForOrg({ db: dbAdmin, orgId, campaignId });
  if (!gbResult.ok) throw new Error(`Givebutter discount-code list failed: ${gbResult.error}`);
  const gbByCode = new Map(gbResult.value.map((c) => [c.code, c]));

  const scholarshipRows = await dbAdmin
    .select({ discountCodeId: scholarships.discountCodeId, eventId: scholarships.eventId })
    .from(scholarships)
    .where(eq(scholarships.orgId, orgId));
  const codeIds = [
    ...new Set(
      scholarshipRows
        .filter((row) => row.eventId === null)
        .map((row) => row.discountCodeId)
        .filter((id): id is string => !!id),
    ),
  ];

  const localCodes = codeIds.length
    ? await dbAdmin
        .select({
          id: discountCodes.id,
          code: discountCodes.code,
          gbId: discountCodes.givebutterDiscountCodeId,
          gbCampaignId: discountCodes.givebutterCampaignId,
          isActive: discountCodes.isActive,
        })
        .from(discountCodes)
        .where(and(eq(discountCodes.orgId, orgId), inArray(discountCodes.id, codeIds)))
    : [];

  // Every existing scholarship-linked discount code (active + inactive) — excluded from the orphan
  // count so a revoked scholarship's lingering Givebutter code isn't miscounted as a non-scholarship
  // promo. (Scholarships with a null/deleted discountCodeId have no code string to match anyway.)
  const scholarshipCodeStrings = new Set(localCodes.map((c) => c.code));

  let matched = 0;
  let created = 0;

  for (const local of localCodes) {
    if (!local.isActive) continue; // only heal active scholarship codes; inactive stay revoked
    // A failure on one code must not abort the batch — log it and reconcile the rest.
    try {
      const gbMatch = gbByCode.get(local.code);
      if (gbMatch) {
        matched++;
        // Backfill or correct the link when either the id OR the campaign is missing/stale.
        if (local.gbId !== String(gbMatch.id) || local.gbCampaignId !== campaignId) {
          await dbAdmin
            .update(discountCodes)
            .set({ givebutterDiscountCodeId: String(gbMatch.id), givebutterCampaignId: campaignId })
            .where(and(eq(discountCodes.id, local.id), eq(discountCodes.orgId, orgId)));
        }
      } else {
        // Absent from Givebutter — clear a stale link so the sync re-creates it (sync no-ops if linked).
        if (local.gbId) {
          await dbAdmin
            .update(discountCodes)
            .set({ givebutterDiscountCodeId: null, givebutterCampaignId: null })
            .where(and(eq(discountCodes.id, local.id), eq(discountCodes.orgId, orgId)));
        }
        const sync = await syncScholarshipCodeToGivebutter(local.id, orgId);
        if (sync.synced) created++;
      }
    } catch (err) {
      logError(err, { action: "scholarship-sync/reconcile", extra: { orgId, discountCodeId: local.id } });
    }
  }

  const orphansInGivebutter = [...gbByCode.keys()].filter((code) => !scholarshipCodeStrings.has(code)).length;
  return { matched, created, orphansInGivebutter };
}
