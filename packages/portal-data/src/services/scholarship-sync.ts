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
import { discountCodes, discountsApplied, events, scholarships } from "@playa-os/db/schema";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { enqueue } from "@playa-os/queue";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import {
  createDiscountCodeForOrg,
  deleteDiscountCodeForOrg,
  type GivebutterDiscountType,
  listDiscountCodesForOrg,
} from "../givebutter/campaigns";
import { assertEventWritable } from "../org/event-writable";
import {
  resolveScholarshipTierMapping,
  type ScholarshipCodeScope,
  scholarshipScopeKey,
} from "../scholarships/tier-mapping";

/** Map a local discount_codes.discountType to a Givebutter type. `set_price` has no GB equivalent. */
function toGivebutterType(discountType: string): GivebutterDiscountType | null {
  if (discountType === "fixed") return "fixed";
  if (discountType === "percent") return "percent";
  return null;
}

/** Scope fields for log context, so a local-only code names the event or year it belongs to. */
function scopeExtra(scope: ScholarshipCodeScope): Record<string, unknown> {
  return "eventId" in scope ? { eventId: scope.eventId } : { year: scope.year };
}

/** The event a code scope belongs to, or null for an annual year. */
function scopeEventId(scope: ScholarshipCodeScope | null): string | null {
  return scope && "eventId" in scope ? scope.eventId : null;
}

/**
 * Whether the code's event is still writable, re-checked under SHARE on `tx` and held to commit
 * (ADR-132). An annual code is always writable. Reconcile and attach use the answer instead of
 * throwing, so an archive that commits mid-batch skips that code rather than failing the batch.
 */
async function eventStillWritable(tx: Tx, orgId: string, eventId: string | null): Promise<boolean> {
  try {
    await assertEventWritable(tx, orgId, eventId);
    return true;
  } catch (err) {
    if (err instanceof EventReadOnlyError) return false;
    throw err;
  }
}

/**
 * Run one reconcile mutation for `local` in its own transaction, after re-checking its event under
 * SHARE (held to commit). The reconcile filter reads `archived` from an unlocked snapshot, so an
 * archive committing during campaign resolution or a Givebutter call is caught here. Returns false,
 * having changed nothing, when the event is now archived.
 */
async function inWritableCodeScope(
  orgId: string,
  local: LocalScholarshipCode,
  write: (tx: Tx) => Promise<void>,
): Promise<boolean> {
  return dbAdmin.transaction(async (tx) => {
    if (!(await eventStillWritable(tx, orgId, scopeEventId(local.scope)))) {
      logWarning("Scholarship code's event was archived during reconcile; left untouched (ADR-132)", {
        action: "scholarship-sync/reconcile",
        extra: {
          event: "scholarship_reconcile_skipped",
          reason: "archived_event",
          orgId,
          discountCodeId: local.id,
          eventId: scopeEventId(local.scope),
        },
      });
      return false;
    }
    await write(tx);
    return true;
  });
}

/**
 * Push a local discount code to Givebutter and store the returned linkage (PLA-937). Idempotent-ish:
 * resolves the campaign mapped to the code's own scope (playa-0i3qp.11.4.12): an event's Base Dues
 * tier for an event code, the year's annual Base Dues tier otherwise. `scope` is the caller's
 * resolved scope; without it the code's own `year` (an event code always passes its event). It then
 * creates the GB code and records `givebutterDiscountCodeId` + `givebutterCampaignId` on the row so a
 * later revoke can DELETE it.
 *
 * Returns `{ synced: false, reason }` (no throw) when Givebutter simply isn't usable for this code —
 * no campaign mapped to its scope (never another scope's), integration inactive, or an unsupported
 * `set_price` type. Throws only on a real Givebutter API failure so the caller can compensate.
 */
export async function syncScholarshipCodeToGivebutter(
  discountCodeId: string,
  orgId: string,
  scope?: ScholarshipCodeScope,
): Promise<{ synced: boolean; reason?: string; campaignId?: string }> {
  const [code] = await dbAdmin
    .select({
      code: discountCodes.code,
      discountType: discountCodes.discountType,
      discountValue: discountCodes.discountValue,
      validUntil: discountCodes.validUntil,
      year: discountCodes.year,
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

  const codeScope = scope ?? (code.year !== null ? { year: code.year } : null);
  if (!codeScope) {
    logWarning("Scholarship code has no event or year; kept local-only", {
      action: "scholarship-sync/syncToGivebutter",
      extra: { orgId, discountCodeId },
    });
    return { synced: false, reason: "no_campaign" };
  }
  const mapping = await resolveScholarshipTierMapping(orgId, codeScope);
  if (!mapping) {
    logWarning("No Givebutter campaign mapped to this scope's Base Dues tier; code kept local-only", {
      action: "scholarship-sync/syncToGivebutter",
      extra: { orgId, discountCodeId, ...scopeExtra(codeScope) },
    });
    return { synced: false, reason: "no_campaign" };
  }
  const { campaignId } = mapping;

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
    // The campaign is returned so a caller that later abandons the code can still find and revoke
    // the provider code (revokeUnresolvedProviderCode).
    return { synced: false, reason: "id_unresolved", campaignId };
  }

  if (!(await attachIfStillLive(discountCodeId, orgId, String(gbId), campaignId, scopeEventId(codeScope)))) {
    logWarning("Scholarship code stopped being live while its Givebutter code was created; revoking it", {
      action: "scholarship-sync/syncToGivebutter",
      extra: { orgId, discountCodeId, ...scopeExtra(codeScope) },
    });
    await revokeUnattachedCode(orgId, campaignId, String(gbId), codeScope);
    return { synced: false, reason: "no_longer_live" };
  }
  return { synced: true };
}

/**
 * Store a new provider link only if the code is still live once the Givebutter create returns
 * (#2380 review). An expiry, use or delete can commit while the create is in flight; it saw no link,
 * so it revoked nothing. Locks the code's scholarships and then the code, the same order
 * `updateScholarshipStatus` takes them, and re-reads both under those locks. A code with no
 * scholarship yet (a create in progress) only has to be active.
 */
async function attachIfStillLive(
  discountCodeId: string,
  orgId: string,
  gbId: string,
  campaignId: string,
  eventId: string | null,
): Promise<boolean> {
  return dbAdmin.transaction(async (tx) => {
    // ADR-132: an event archived while the provider code was being created takes no link; the
    // caller revokes the provider code. The event stays FOR SHARE to commit.
    if (!(await eventStillWritable(tx, orgId, eventId))) return false;
    const linked = await tx
      .select({ status: scholarships.status })
      .from(scholarships)
      .where(and(eq(scholarships.discountCodeId, discountCodeId), eq(scholarships.orgId, orgId)))
      .for("update");
    const [code] = await tx
      .select({ isActive: discountCodes.isActive })
      .from(discountCodes)
      .where(and(eq(discountCodes.id, discountCodeId), eq(discountCodes.orgId, orgId)))
      .for("update");
    if (code?.isActive !== true || linked.some((row) => row.status !== "assigned")) return false;
    await tx
      .update(discountCodes)
      .set({ givebutterDiscountCodeId: gbId, givebutterCampaignId: campaignId })
      .where(and(eq(discountCodes.id, discountCodeId), eq(discountCodes.orgId, orgId)));
    return true;
  });
}

/** The durable delete job for one Givebutter code. An event code's job also names its event. */
function cleanupJob(orgId: string, campaignId: string, gbId: string, scope: ScholarshipCodeScope) {
  return {
    type: "givebutter_discount_cleanup" as const,
    orgId,
    campaignId,
    discountCodeId: gbId,
    ...("eventId" in scope ? { eventId: scope.eventId } : {}),
    retryCount: 0,
  };
}

/**
 * Delete a Givebutter code that was created but never attached. When the delete fails, queue it
 * durably; nothing local points at the code, so no later revoke would find it. Throws when the
 * enqueue fails too, so the caller logs the code that is still live.
 */
async function revokeUnattachedCode(orgId: string, campaignId: string, gbId: string, scope: ScholarshipCodeScope) {
  const deleted = await deleteDiscountCodeForOrg({ db: dbAdmin, orgId, campaignId, discountCodeId: gbId }).catch(
    () => null,
  );
  if (deleted?.ok) return;
  await enqueue("givebutter_discount_cleanup", cleanupJob(orgId, campaignId, gbId, scope));
}

/**
 * Revoke a provider code whose id `syncScholarshipCodeToGivebutter` could not resolve
 * (`id_unresolved`), when the caller abandons its local code (playa-0i3qp.11.2.58 review). The id
 * is looked up once more by the code string; when found, the code is deleted or its delete durably
 * queued. Returns false when it still cannot be found: the caller must keep its local code row as
 * the tracking record, since nothing else names the live provider code.
 */
export async function revokeUnresolvedProviderCode(input: {
  orgId: string;
  campaignId: string;
  code: string;
  scope: ScholarshipCodeScope;
}): Promise<boolean> {
  const { orgId, campaignId, code, scope } = input;
  const list = await listDiscountCodesForOrg({ db: dbAdmin, orgId, campaignId });
  const gbId = list.ok ? list.value.find((remote) => remote.code === code)?.id : undefined;
  if (!gbId) return false;
  await revokeUnattachedCode(orgId, campaignId, String(gbId), scope);
  return true;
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
    // The credential read runs on `client`: inside a caller's transaction it must not check out a
    // second pooled connection while that transaction holds its row and event locks.
    const result = await deleteDiscountCodeForOrg({
      db: client,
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
 * Reactivate a discount code locally (set is_active = true) (PLA-937). orgId required for the same
 * cross-tenant safety as deactivate. This only writes the local row, so it is safe inside the
 * caller's transaction; re-create the Givebutter code with `syncReactivatedDiscountCode` after that
 * transaction commits.
 */
export async function reactivateDiscountCode(discountCodeId: string, orgId: string, tx?: Tx) {
  await (tx ?? dbAdmin)
    .update(discountCodes)
    .set({ isActive: true })
    .where(and(eq(discountCodes.id, discountCodeId), eq(discountCodes.orgId, orgId)));
}

/**
 * Re-create a reactivated code in Givebutter. Givebutter has no reactivate — deactivate deletes the
 * code — so this re-creates it, in the campaign of the code's own scope: the event's for an event
 * code (playa-0i3qp.11.4.12), the year's annual one otherwise.
 *
 * Call it only after the transaction that reactivated the code has committed: the sync stores the
 * new provider link through `dbAdmin`, which would wait forever on that transaction's row lock while
 * the transaction waits on the sync (#2380 review). Best-effort: the local reactivate stays
 * authoritative and a Givebutter failure is logged, not thrown.
 */
export async function syncReactivatedDiscountCode(discountCodeId: string, orgId: string, eventId?: string | null) {
  try {
    await syncScholarshipCodeToGivebutter(discountCodeId, orgId, eventId ? { eventId } : undefined);
  } catch (err) {
    logError(err, { action: "scholarship-sync/reactivate-gb", extra: { orgId, discountCodeId, eventId } });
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

interface LocalScholarshipCode {
  id: string;
  code: string;
  gbId: string | null;
  gbCampaignId: string | null;
  isActive: boolean | null;
  scope: ScholarshipCodeScope;
  /** The code's event is archived (ADR-132): reconcile leaves it untouched. */
  archived: boolean;
}

/**
 * Each scholarship's code with the scope it belongs to: its event, else its year. A code with
 * neither is skipped. A code whose event is archived is marked, so reconcile can leave it alone.
 */
async function scopedScholarshipCodes(orgId: string): Promise<LocalScholarshipCode[]> {
  const rows = await dbAdmin
    .select({
      discountCodeId: scholarships.discountCodeId,
      eventId: scholarships.eventId,
      year: scholarships.year,
      eventStatus: sql<
        string | null
      >`(select ${events.status} from ${events} where ${events.id} = ${scholarships.eventId} and ${events.orgId} = ${orgId})`,
    })
    .from(scholarships)
    .where(eq(scholarships.orgId, orgId));
  const scopeByCode = new Map<string, ScholarshipCodeScope>();
  const archivedCodes = new Set<string>();
  for (const row of rows) {
    if (!row.discountCodeId) continue;
    if (row.eventId) scopeByCode.set(row.discountCodeId, { eventId: row.eventId });
    else if (row.year !== null) scopeByCode.set(row.discountCodeId, { year: row.year });
    if (row.eventId && row.eventStatus === "archived") archivedCodes.add(row.discountCodeId);
  }
  if (scopeByCode.size === 0) return [];
  const codes = await dbAdmin
    .select({
      id: discountCodes.id,
      code: discountCodes.code,
      gbId: discountCodes.givebutterDiscountCodeId,
      gbCampaignId: discountCodes.givebutterCampaignId,
      isActive: discountCodes.isActive,
    })
    .from(discountCodes)
    .where(and(eq(discountCodes.orgId, orgId), inArray(discountCodes.id, [...scopeByCode.keys()])));
  return codes.flatMap((code) => {
    const scope = scopeByCode.get(code.id);
    return scope ? [{ ...code, scope, archived: archivedCodes.has(code.id) }] : [];
  });
}

/**
 * The campaign each scope with an active code maps to. Only those scopes are resolved, never every
 * event. A scope with no mapping is skipped and logged: its codes stay local-only.
 */
async function campaignsByScope(orgId: string, codes: LocalScholarshipCode[]): Promise<Map<string, string>> {
  const scopes = new Map(codes.filter((c) => c.isActive).map((c) => [scholarshipScopeKey(c.scope), c.scope]));
  const campaigns = new Map<string, string>();
  for (const [key, scope] of scopes) {
    const mapping = await resolveScholarshipTierMapping(orgId, scope);
    if (mapping) campaigns.set(key, mapping.campaignId);
    else
      logWarning("No Givebutter campaign mapped to this scope's Base Dues tier; reconcile skipped it", {
        action: "scholarship-sync/reconcile",
        extra: { orgId, ...scopeExtra(scope) },
      });
  }
  return campaigns;
}

/**
 * Before reconcile moves a code's provider link to another campaign, durably queue the delete of
 * the code it was linked to (#2380 review). That code would otherwise stay redeemable in the old
 * campaign with nothing left pointing at it, and a later expiry or delete would revoke only the
 * replacement. Throws when the enqueue fails, so the caller keeps the old link and a later
 * reconcile retries rather than losing the code's identity.
 */
async function queueRelinkedCodeCleanup(orgId: string, local: LocalScholarshipCode, campaignId: string) {
  if (!local.gbId || !local.gbCampaignId || local.gbCampaignId === campaignId) return;
  await enqueue("givebutter_discount_cleanup", cleanupJob(orgId, local.gbCampaignId, local.gbId, local.scope));
}

/**
 * An active code whose scope maps to no campaign but still carries a provider link: the old
 * org-wide fallback synced it into another scope's campaign, where it stays redeemable (#2380
 * review). Durably queue that code's delete, then clear the link. The local code stays active; it
 * is local-only until its scope is mapped. A failed enqueue throws first, so the link is kept and a
 * later reconcile retries.
 */
async function unlinkUnmappedCode(orgId: string, local: LocalScholarshipCode) {
  const { gbId, gbCampaignId } = local;
  if (!gbId || !gbCampaignId) return;
  await inWritableCodeScope(orgId, local, async (tx) => {
    await enqueue("givebutter_discount_cleanup", cleanupJob(orgId, gbCampaignId, gbId, local.scope));
    await tx
      .update(discountCodes)
      .set({ givebutterDiscountCodeId: null, givebutterCampaignId: null })
      .where(and(eq(discountCodes.id, local.id), eq(discountCodes.orgId, orgId)));
  });
}

/** Heal one active code against its campaign's remote codes; returns whether it matched or was re-created. */
async function healCode(
  orgId: string,
  local: LocalScholarshipCode,
  campaignId: string,
  remote: Map<string, { id: number }>,
): Promise<"matched" | "created" | null> {
  const gbMatch = remote.get(local.code);
  if (gbMatch) {
    // Backfill or correct the link when either the id OR the campaign is missing/stale.
    if (local.gbId !== String(gbMatch.id) || local.gbCampaignId !== campaignId) {
      const healed = await inWritableCodeScope(orgId, local, async (tx) => {
        await queueRelinkedCodeCleanup(orgId, local, campaignId);
        await tx
          .update(discountCodes)
          .set({ givebutterDiscountCodeId: String(gbMatch.id), givebutterCampaignId: campaignId })
          .where(and(eq(discountCodes.id, local.id), eq(discountCodes.orgId, orgId)));
      });
      if (!healed) return null;
    }
    return "matched";
  }
  // Absent from Givebutter — clear a stale link so the sync re-creates it (sync no-ops if linked).
  const cleared = await inWritableCodeScope(orgId, local, async (tx) => {
    if (!local.gbId) return;
    await queueRelinkedCodeCleanup(orgId, local, campaignId);
    await tx
      .update(discountCodes)
      .set({ givebutterDiscountCodeId: null, givebutterCampaignId: null })
      .where(and(eq(discountCodes.id, local.id), eq(discountCodes.orgId, orgId)));
  });
  if (!cleared) return null;
  // The re-create's attach re-checks the event under SHARE and revokes the provider code when an
  // archive committed in between (attachIfStillLive).
  const sync = await syncScholarshipCodeToGivebutter(local.id, orgId, local.scope);
  return sync.synced ? "created" : null;
}

/** One structured warn line per archived event whose scholarship codes reconcile skipped. */
function warnArchivedEventsSkipped(orgId: string, codes: LocalScholarshipCode[]) {
  const skipped = new Map<string, number>();
  for (const code of codes) {
    if (!code.archived || !("eventId" in code.scope)) continue;
    const { eventId } = code.scope;
    skipped.set(eventId, (skipped.get(eventId) ?? 0) + 1);
  }
  for (const [eventId, skippedCodes] of skipped) {
    logWarning("Archived event's scholarship codes skipped by reconcile (ADR-132)", {
      action: "scholarship-sync/reconcile",
      extra: { event: "scholarship_reconcile_skipped", reason: "archived_event", orgId, eventId, skippedCodes },
    });
  }
}

/**
 * Reconcile local scholarship discount codes against Givebutter (PLA-938), per scope
 * (playa-0i3qp.11.4.12). Each active scholarship code is healed against the campaign its own scope
 * maps to: if that campaign has a code with the same string, count it matched and backfill/correct
 * the stored link; if it is missing, re-create it there. Each distinct campaign is listed once and
 * matched against the codes of every scope that resolved to it, so legacy data mapping one campaign
 * to two scopes still heals both. An active code in a scope with no mapping loses any provider link
 * it still carries, after its delete is queued. Givebutter codes with no matching scholarship code anywhere in the
 * org are reported (not deleted — they may be non-scholarship promos). Returns counts for the admin
 * refresh banner.
 */
export async function reconcileScholarshipCodes(orgId: string): Promise<ScholarshipReconcileResult> {
  const codes = await scopedScholarshipCodes(orgId);
  // An archived event is read-only (ADR-132). Heal, unlink and re-create are admin edits, so its
  // codes are skipped (logged per event) and only count toward the orphan exclusion below.
  const writable = codes.filter((code) => !code.archived);
  warnArchivedEventsSkipped(orgId, codes);
  const campaigns = await campaignsByScope(orgId, writable);
  // Every scholarship code string (active + inactive, any scope) — excluded from the orphan count
  // so a revoked scholarship's lingering code, or another scope's code in a shared campaign, is never
  // miscounted as a non-scholarship promo.
  const scholarshipCodeStrings = new Set(codes.map((c) => c.code));
  const result: ScholarshipReconcileResult = { matched: 0, created: 0, orphansInGivebutter: 0 };

  for (const code of writable) {
    if (!code.isActive || campaigns.has(scholarshipScopeKey(code.scope))) continue;
    try {
      await unlinkUnmappedCode(orgId, code);
    } catch (err) {
      logError(err, { action: "scholarship-sync/reconcile-unmapped", extra: { orgId, discountCodeId: code.id } });
    }
  }

  for (const campaignId of new Set(campaigns.values())) {
    const gbResult = await listDiscountCodesForOrg({ db: dbAdmin, orgId, campaignId });
    if (!gbResult.ok) throw new Error(`Givebutter discount-code list failed: ${gbResult.error}`);
    const remote = new Map(gbResult.value.map((c) => [c.code, c]));
    const local = writable.filter((c) => c.isActive && campaigns.get(scholarshipScopeKey(c.scope)) === campaignId);
    for (const code of local) {
      // A failure on one code must not abort the batch — log it and reconcile the rest.
      try {
        const outcome = await healCode(orgId, code, campaignId, remote);
        if (outcome === "matched") result.matched++;
        if (outcome === "created") result.created++;
      } catch (err) {
        logError(err, { action: "scholarship-sync/reconcile", extra: { orgId, discountCodeId: code.id } });
      }
    }
    result.orphansInGivebutter += [...remote.keys()].filter((code) => !scholarshipCodeStrings.has(code)).length;
  }
  return result;
}
