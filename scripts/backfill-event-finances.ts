import postgres, { type Sql, type TransactionSql } from "postgres";

import { inEventBackfillTransaction } from "./event-backfill-transaction";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const rollbackDryRun = new Error("EVENT_FINANCIAL_BACKFILL_DRY_RUN");
const FINANCIAL_TABLES = [
  "fee_tiers",
  "dues_collections",
  "discount_code_events",
  "fee_assignments",
  "discounts_applied",
  "scholarships",
  "pricing_windows",
  "dues_payments",
] as const;

type FinancialTable = (typeof FINANCIAL_TABLES)[number];
type Status = "mapped" | "unresolved" | "excluded";

interface Row {
  id?: string;
  org_id: string;
  event_id: string | null;
  source_json: string;
  [key: string]: unknown;
}

interface Counts {
  mapped: number;
  unresolved: number;
  excluded: number;
}

interface Disposition {
  status: Status;
  eventId: string | null;
  reason: string | null;
}

interface BackfillReport {
  mappings: Record<string, Counts>;
  eventTotals: Array<{ org_id: string; event_id: string; line_count: number; total: string }>;
  cutover: { ready: boolean; unresolvedMappings: number };
}

interface SourceConflictIndex {
  byEvent: Map<string, Set<string>>;
  dispositions: Map<string, Disposition>;
}

function fingerprint(row: Row): string {
  const { event_id: _eventId, updated_at: _updatedAt, source_json: _sourceJson, ...source } = row;
  return createHash("sha256").update(JSON.stringify(source)).digest("hex");
}

async function rows(tx: TransactionSql, table: FinancialTable, orgId?: string) {
  if (table === "discount_code_events") return [] as Row[];
  if (orgId) {
    return tx<Row[]>`SELECT source.*, to_jsonb(source)::text AS source_json
      FROM ${tx(table)} source WHERE source.org_id = ${orgId} ORDER BY source.org_id, source.id`;
  }
  return tx<Row[]>`SELECT source.*, to_jsonb(source)::text AS source_json
    FROM ${tx(table)} source ORDER BY source.org_id, source.id`;
}

async function yearEvent(tx: TransactionSql, orgId: string, year: number | null): Promise<Disposition> {
  if (year === null || !Number.isInteger(year)) {
    return { status: "unresolved", eventId: null, reason: "source_year_missing" };
  }
  const mappings = await tx<{ status: string; target_event_id: string | null }[]>`
    SELECT status, target_event_id FROM public.event_migration_mappings
    WHERE source_table = 'camp_years' AND org_id = ${orgId} AND source_key = ${String(year)}`;
  const mapping = mappings[0];
  if (!mapping?.target_event_id || mapping.status === "excluded") {
    return { status: "unresolved", eventId: null, reason: "camp_year_event_mapping_missing" };
  }
  const event = await tx<{ exists: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM public.events WHERE org_id = ${orgId} AND id = ${mapping.target_event_id}) AS exists`;
  if (!event[0]?.exists) {
    return { status: "unresolved", eventId: null, reason: "camp_year_target_event_missing" };
  }
  return mapping.status === "mapped"
    ? { status: "mapped", eventId: String(mapping.target_event_id), reason: null }
    : { status: "unresolved", eventId: String(mapping.target_event_id), reason: "camp_year_event_unresolved" };
}

async function eventForRow(tx: TransactionSql, row: Row, year: number | null): Promise<Disposition> {
  const orgId = String(row.org_id);
  const existingEventId = row.event_id ? String(row.event_id) : null;
  if (existingEventId) {
    const event = await tx<{ exists: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM public.events WHERE org_id = ${orgId} AND id = ${existingEventId}) AS exists`;
    if (!event[0]?.exists) {
      return { status: "unresolved", eventId: null, reason: "existing_event_reference_not_found_in_org" };
    }
    return { status: "mapped", eventId: existingEventId, reason: null };
  }
  return yearEvent(tx, orgId, year);
}

async function eventFromFeeTier(tx: TransactionSql, orgId: string, feeTierId: string): Promise<Disposition | null> {
  const tiers = await tx<{ event_id: string | null; mapping_status: string | null }[]>`
    SELECT tier.event_id, mapping.status AS mapping_status
    FROM public.fee_tiers tier
    LEFT JOIN public.event_migration_mappings mapping
      ON mapping.source_table = 'fee_tiers' AND mapping.org_id = tier.org_id AND mapping.source_key = tier.id::text
    WHERE tier.org_id = ${orgId} AND tier.id = ${feeTierId}`;
  const tier = tiers[0];
  if (!tier?.event_id) return null;
  const event = await tx<{ exists: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM public.events WHERE org_id = ${orgId} AND id = ${tier.event_id}) AS exists`;
  if (!event[0]?.exists) {
    return { status: "unresolved", eventId: null, reason: "fee_tier_event_missing_in_org" };
  }
  return tier.mapping_status === "mapped"
    ? { status: "mapped", eventId: String(tier.event_id), reason: null }
    : { status: "unresolved", eventId: String(tier.event_id), reason: "fee_tier_event_unresolved" };
}

async function sourceRowsForDiscountEvents(tx: TransactionSql, orgId?: string): Promise<Row[]> {
  return tx<Row[]>`
    SELECT code.org_id, code.id AS discount_code_id, code.id AS source_id, code.year, NULL::uuid AS event_id,
      NULL::uuid AS user_id,
      'discount_codes'::text AS source_table,
      jsonb_build_object('id', code.id, 'org_id', code.org_id, 'year', code.year)::text AS source_json
    FROM public.discount_codes code
    WHERE code.year IS NOT NULL AND (${orgId ?? null}::uuid IS NULL OR code.org_id = ${orgId ?? null})
    UNION
    SELECT applied.org_id, applied.discount_code_id, applied.id AS source_id, applied.year, applied.event_id,
      applied.user_id,
      'discounts_applied'::text AS source_table,
      jsonb_build_object('id', applied.id, 'org_id', applied.org_id, 'discount_code_id', applied.discount_code_id,
        'year', applied.year)::text AS source_json
    FROM public.discounts_applied applied
    WHERE (applied.year IS NOT NULL OR applied.event_id IS NOT NULL)
      AND (${orgId ?? null}::uuid IS NULL OR applied.org_id = ${orgId ?? null})
    UNION
    SELECT scholarship.org_id, scholarship.discount_code_id, scholarship.id AS source_id, scholarship.year, scholarship.event_id,
      scholarship.user_id,
      'scholarships'::text AS source_table,
      jsonb_build_object('id', scholarship.id, 'org_id', scholarship.org_id,
        'discount_code_id', scholarship.discount_code_id, 'year', scholarship.year)::text AS source_json
    FROM public.scholarships scholarship
    WHERE (scholarship.year IS NOT NULL OR scholarship.event_id IS NOT NULL)
      AND scholarship.discount_code_id IS NOT NULL
      AND (${orgId ?? null}::uuid IS NULL OR scholarship.org_id = ${orgId ?? null})
    ORDER BY org_id, discount_code_id, year, source_table, source_id`;
}

async function saveMapping(
  tx: TransactionSql,
  table: FinancialTable,
  key: string,
  orgId: string,
  disposition: Disposition,
  sourceFingerprint: string,
) {
  const previous = await tx<{ status: string; target_event_id: string | null; source_fingerprint: string }[]>`
    SELECT status, target_event_id, source_fingerprint FROM public.event_migration_mappings
    WHERE source_table = ${table} AND org_id = ${orgId} AND source_key = ${key} FOR UPDATE`;
  if (previous[0] && previous[0].status !== "unresolved") {
    if (previous[0].source_fingerprint !== sourceFingerprint) {
      throw new Error(`Financial source changed after mapping: ${table}/${orgId}/${key}`);
    }
    const verifiedDeletionExclusion =
      disposition.status === "excluded" &&
      [
        "financial_profile_account_deleted",
        "discount_code_profile_account_deleted",
        "discount_code_financial_profile_account_deleted",
      ].includes(String(disposition.reason));
    if (
      previous[0].status === "mapped" &&
      !verifiedDeletionExclusion &&
      previous[0].target_event_id !== disposition.eventId
    ) {
      throw new Error(`Financial target changed after mapping: ${table}/${orgId}/${key}`);
    }
  }
  const targetEventId = disposition.status === "excluded" ? null : disposition.eventId;
  await tx`
    INSERT INTO public.event_migration_mappings (
      source_table, source_key, org_id, target_table, target_event_id,
      target_participation_event_id, target_participation_id, status, blocking_reason, source_fingerprint
    ) VALUES (
      ${table}, ${key}, ${orgId}, 'events', ${targetEventId}, NULL, NULL,
      ${disposition.status}, ${disposition.reason}, ${sourceFingerprint}
    )
    ON CONFLICT (source_table, org_id, source_key) DO UPDATE SET
      target_event_id = EXCLUDED.target_event_id,
      target_participation_event_id = NULL,
      target_participation_id = NULL,
      status = EXCLUDED.status,
      blocking_reason = EXCLUDED.blocking_reason,
      source_fingerprint = EXCLUDED.source_fingerprint,
      updated_at = now()`;
}

async function addCount(counts: Record<string, Counts>, table: string, status: Status) {
  counts[table] ??= { mapped: 0, unresolved: 0, excluded: 0 };
  counts[table][status] += 1;
}

async function conflict(tx: TransactionSql, table: FinancialTable, row: Row, eventId: string) {
  const orgId = String(row.org_id);
  const id = String(row.id);
  if (table === "fee_tiers") {
    const found = await tx<{ id: string }[]>`SELECT id FROM public.fee_tiers
      WHERE org_id = ${orgId} AND event_id = ${eventId} AND name = ${String(row.name)} AND id <> ${id} LIMIT 1`;
    return found.length > 0;
  }
  if (table === "fee_assignments") {
    const found = await tx<{ id: string }[]>`SELECT id FROM public.fee_assignments
      WHERE org_id = ${orgId} AND event_id = ${eventId} AND user_id = ${String(row.user_id)}
        AND fee_type = ${String(row.fee_type)} AND id <> ${id} LIMIT 1`;
    return found.length > 0;
  }
  if (table === "discounts_applied") {
    const found = await tx<{ id: string }[]>`SELECT id FROM public.discounts_applied
      WHERE org_id = ${orgId} AND event_id = ${eventId} AND user_id = ${String(row.user_id)}
        AND discount_code_id = ${String(row.discount_code_id)} AND id <> ${id} LIMIT 1`;
    return found.length > 0;
  }
  if (table === "scholarships") {
    const found = await tx<{ id: string }[]>`SELECT id FROM public.scholarships
      WHERE org_id = ${orgId} AND event_id = ${eventId} AND user_id = ${String(row.user_id)} AND id <> ${id} LIMIT 1`;
    return found.length > 0;
  }
  return false;
}

async function conflictsWithSourceRows(
  table: "fee_assignments" | "discounts_applied" | "scholarships",
  row: Row,
  eventId: string,
  candidatesByEvent: SourceConflictIndex,
) {
  const attribute =
    table === "fee_assignments"
      ? String(row.fee_type)
      : table === "discounts_applied"
        ? String(row.discount_code_id ?? "")
        : "";
  const key = [row.org_id, row.user_id, attribute, eventId].join(":");
  return [...(candidatesByEvent.byEvent.get(key) ?? [])].some((sourceId) => sourceId !== String(row.id));
}

async function indexSourceConflicts(
  tx: TransactionSql,
  table: "fee_assignments" | "discounts_applied" | "scholarships",
  candidates: Row[],
): Promise<SourceConflictIndex> {
  const byEvent = new Map<string, Set<string>>();
  const dispositions = new Map<string, Disposition>();
  for (const candidate of candidates) {
    if (!candidate.id) continue;
    const year = candidate.year === null || candidate.year === undefined ? null : Number(candidate.year);
    const feeTierId = candidate.fee_tier_id ? String(candidate.fee_tier_id) : null;
    const tierEvent =
      table === "fee_assignments" && !candidate.event_id && feeTierId
        ? await eventFromFeeTier(tx, String(candidate.org_id), feeTierId)
        : null;
    const disposition = tierEvent ?? (await eventForRow(tx, candidate, year));
    dispositions.set(`${candidate.org_id}:${candidate.id}`, disposition);
    if (!candidate.user_id || disposition.status !== "mapped" || !disposition.eventId) continue;
    const attribute =
      table === "fee_assignments"
        ? String(candidate.fee_type)
        : table === "discounts_applied"
          ? String(candidate.discount_code_id ?? "")
          : "";
    const key = [candidate.org_id, candidate.user_id, attribute, disposition.eventId].join(":");
    const sourceIds = byEvent.get(key) ?? new Set<string>();
    sourceIds.add(String(candidate.id));
    byEvent.set(key, sourceIds);
  }
  return { byEvent, dispositions };
}

async function parentEvent(tx: TransactionSql, orgId: string, table: "fee_tiers", id: string) {
  const found = await tx<{ event_id: string | null; year: number | null }[]>`
    SELECT event_id, year FROM public.${tx(table)} WHERE org_id = ${orgId} AND id = ${id}`;
  return found[0] ?? null;
}

async function participationExists(tx: TransactionSql, orgId: string, eventId: string, profileId: string) {
  const found = await tx<{ exists: boolean }[]>`SELECT EXISTS (
    SELECT 1 FROM public.event_participations
    WHERE org_id = ${orgId} AND event_id = ${eventId} AND profile_id = ${profileId}
  ) AS exists`;
  return found[0]?.exists === true;
}

async function discountEventExists(tx: TransactionSql, orgId: string, eventId: string, discountCodeId: string) {
  const found = await tx<{ exists: boolean }[]>`SELECT EXISTS (
    SELECT 1 FROM public.discount_code_events
    WHERE org_id = ${orgId} AND event_id = ${eventId} AND discount_code_id = ${discountCodeId}
  ) AS exists`;
  return found[0]?.exists === true;
}

async function discountCodeOwnedByOrg(tx: TransactionSql, orgId: string, discountCodeId: string) {
  const found = await tx<{ exists: boolean }[]>`SELECT EXISTS (
    SELECT 1 FROM public.discount_codes WHERE org_id = ${orgId} AND id = ${discountCodeId}
  ) AS exists`;
  return found[0]?.exists === true;
}

async function processRows(
  tx: TransactionSql,
  table: Exclude<FinancialTable, "discount_code_events">,
  allRows: Row[],
  counts: Record<string, Counts>,
  pendingDeletionProfileIds: Set<string>,
  deletedProfileIds: Set<string>,
  sourceConflictIndex?: SourceConflictIndex,
) {
  const conflicts = sourceConflictIndex ?? { byEvent: new Map<string, Set<string>>(), dispositions: new Map() };
  for (const row of allRows) {
    const orgId = String(row.org_id);
    const id = String(row.id);
    const yearField = table === "dues_collections" ? "camp_year" : "year";
    const yearValue = row[yearField];
    const year = yearValue === null || yearValue === undefined ? null : Number(yearValue);
    const sourceFingerprint = fingerprint(row);
    let disposition: Disposition;
    const userId = row.user_id ? String(row.user_id) : null;
    if (userId && pendingDeletionProfileIds.has(userId)) {
      disposition = {
        status: "unresolved",
        eventId: row.event_id ? String(row.event_id) : null,
        reason: "financial_profile_account_deletion_pending",
      };
    } else if (userId && deletedProfileIds.has(userId)) {
      disposition = { status: "excluded", eventId: null, reason: "financial_profile_account_deleted" };
    } else if (table === "dues_payments" && row.category === "donation" && !row.event_id) {
      disposition = { status: "excluded", eventId: null, reason: "organization_donation_unallocated" };
    } else if (table === "dues_payments" && !row.event_id && !row.fee_tier_id) {
      disposition = { status: "unresolved", eventId: null, reason: "dues_line_event_provenance_missing" };
    } else {
      const feeTierId = row.fee_tier_id ? String(row.fee_tier_id) : null;
      const tierEvent =
        !row.event_id &&
        feeTierId &&
        (table === "fee_assignments" || table === "pricing_windows" || table === "dues_payments")
          ? await eventFromFeeTier(tx, orgId, feeTierId)
          : null;
      disposition = conflicts.dispositions.get(`${orgId}:${id}`) ?? tierEvent ?? (await eventForRow(tx, row, year));
    }

    if (disposition.eventId && disposition.status === "mapped") {
      const eventId = disposition.eventId;
      if (table === "dues_payments") {
        const paymentId = String(row.payment_id);
        const payment = await tx<{ exists: boolean }[]>`SELECT EXISTS (
          SELECT 1 FROM public.payments WHERE org_id = ${orgId} AND id = ${paymentId}
        ) AS exists`;
        if (!payment[0]?.exists) {
          disposition = { status: "unresolved", eventId, reason: "payment_parent_missing_or_cross_org" };
        }
      }
      if (table === "fee_assignments" || table === "discounts_applied" || table === "scholarships") {
        const profileId = String(row.user_id);
        if (!(await participationExists(tx, orgId, eventId, profileId))) {
          disposition = { status: "unresolved", eventId, reason: "event_participation_missing" };
        }
      }
      if (table === "fee_assignments" || table === "pricing_windows" || table === "dues_payments") {
        const tierId = row.fee_tier_id ? String(row.fee_tier_id) : null;
        if (tierId) {
          const tier = await parentEvent(tx, orgId, "fee_tiers", tierId);
          if (!tier) {
            disposition = { status: "unresolved", eventId, reason: "fee_tier_missing_in_org" };
          } else if (tier.event_id !== eventId) {
            disposition = { status: "unresolved", eventId, reason: "fee_tier_event_conflict" };
          }
        }
      }
      if (table === "discounts_applied" || table === "scholarships") {
        const codeId = row.discount_code_id ? String(row.discount_code_id) : null;
        if (codeId && !(await discountEventExists(tx, orgId, eventId, codeId))) {
          disposition = { status: "unresolved", eventId, reason: "discount_code_event_eligibility_missing" };
        }
        if (disposition.status === "mapped" && (await conflictsWithSourceRows(table, row, eventId, conflicts))) {
          disposition = { status: "unresolved", eventId, reason: "event_obligation_unique_conflict" };
        }
      }
      if (
        table === "fee_assignments" &&
        disposition.status === "mapped" &&
        (await conflictsWithSourceRows(table, row, eventId, conflicts))
      ) {
        disposition = { status: "unresolved", eventId, reason: "event_obligation_unique_conflict" };
      }
      if (disposition.status === "mapped" && (await conflict(tx, table, row, eventId))) {
        disposition = { status: "unresolved", eventId, reason: "event_obligation_unique_conflict" };
      }
    }

    if (disposition.status === "mapped" && disposition.eventId && row.event_id !== disposition.eventId) {
      await tx`UPDATE public.${tx(table)} SET event_id = ${disposition.eventId}
        WHERE org_id = ${orgId} AND id = ${id}`;
    }
    await saveMapping(tx, table, id, orgId, disposition, sourceFingerprint);
    await addCount(counts, table, disposition.status);
  }
}

export async function backfillEventFinances(
  database: Sql | TransactionSql,
  apply = false,
  orgId?: string,
): Promise<BackfillReport> {
  const counts: Record<string, Counts> = {};
  let report: BackfillReport = { mappings: counts, eventTotals: [], cutover: { ready: false, unresolvedMappings: 0 } };
  try {
    await inEventBackfillTransaction(database, apply, async (tx) => {
      await tx`LOCK TABLE public.fee_tiers, public.dues_collections, public.discount_codes,
        public.discount_code_events, public.fee_assignments, public.discounts_applied, public.scholarships,
        public.pricing_windows, public.payments, public.dues_payments, public.event_migration_mappings
        IN SHARE ROW EXCLUSIVE MODE`;

      const feeTiersRows = await rows(tx, "fee_tiers", orgId);
      const collectionRows = await rows(tx, "dues_collections", orgId);
      const feeAssignmentRows = await rows(tx, "fee_assignments", orgId);
      const appliedDiscountRows = await rows(tx, "discounts_applied", orgId);
      const scholarshipRows = await rows(tx, "scholarships", orgId);
      const pricingWindowRows = await rows(tx, "pricing_windows", orgId);
      const lineItemRows = await rows(tx, "dues_payments", orgId);
      const deletionProfiles = await tx<{ profile_id: string; status: string }[]>`
        SELECT DISTINCT unnest(profile_ids)::text AS profile_id, status FROM public.account_deletions`;
      const pendingDeletionProfileIds = new Set(
        deletionProfiles.filter((row) => row.status !== "completed").map((row) => String(row.profile_id)),
      );
      const deletedProfileIds = new Set(
        deletionProfiles.filter((row) => row.status === "completed").map((row) => String(row.profile_id)),
      );

      await processRows(tx, "fee_tiers", feeTiersRows, counts, pendingDeletionProfileIds, deletedProfileIds);
      await processRows(tx, "dues_collections", collectionRows, counts, pendingDeletionProfileIds, deletedProfileIds);

      const feeAssignmentConflictIndex = await indexSourceConflicts(tx, "fee_assignments", feeAssignmentRows);
      const appliedDiscountConflictIndex = await indexSourceConflicts(tx, "discounts_applied", appliedDiscountRows);
      const scholarshipConflictIndex = await indexSourceConflicts(tx, "scholarships", scholarshipRows);
      const discountEventSources = await sourceRowsForDiscountEvents(tx, orgId);
      for (const source of discountEventSources) {
        if (!source.discount_code_id || ((source.year === null || source.year === undefined) && !source.event_id))
          continue;
        const orgId = String(source.org_id);
        const userId = source.user_id ? String(source.user_id) : null;
        let event =
          userId && pendingDeletionProfileIds.has(userId)
            ? {
                status: "unresolved" as const,
                eventId: source.event_id ? String(source.event_id) : null,
                reason: "account_deletion_pending",
              }
            : userId && deletedProfileIds.has(userId)
              ? { status: "excluded" as const, eventId: null, reason: "profile_account_deleted" }
              : source.event_id
                ? await eventForRow(
                    tx,
                    source,
                    source.year === null || source.year === undefined ? null : Number(source.year),
                  )
                : await yearEvent(tx, orgId, Number(source.year));
        const codeOwned = await discountCodeOwnedByOrg(tx, orgId, String(source.discount_code_id));
        if (!codeOwned && event.status !== "excluded")
          event = { status: "unresolved", eventId: event.eventId, reason: "discount_code_missing_or_cross_org" };
        if (event.status === "mapped" && event.eventId && source.source_table !== "discount_codes") {
          const userId = source.user_id ? String(source.user_id) : null;
          if (!userId || !(await participationExists(tx, orgId, event.eventId, userId))) {
            event = { status: "unresolved", eventId: event.eventId, reason: "event_participation_missing" };
          }
          if (event.status === "mapped" && event.eventId) {
            const table = source.source_table as "discounts_applied" | "scholarships";
            const obligation = { ...source, id: String(source.source_id) } as Row;
            const conflictIndex =
              table === "discounts_applied" ? appliedDiscountConflictIndex : scholarshipConflictIndex;
            if (await conflictsWithSourceRows(table, obligation, event.eventId, conflictIndex)) {
              event = { status: "unresolved", eventId: event.eventId, reason: "event_obligation_unique_conflict" };
            }
          }
        }
        if (event.status === "mapped" && event.eventId) {
          await tx`INSERT INTO public.discount_code_events (org_id, discount_code_id, event_id)
            VALUES (${orgId}, ${String(source.discount_code_id)}, ${event.eventId}) ON CONFLICT DO NOTHING`;
        }
        const disposition =
          event.status === "mapped"
            ? event
            : { ...event, reason: `discount_code_${event.reason ?? "event_mapping_unresolved"}` };
        const sourceFingerprint = createHash("sha256").update(String(source.source_json)).digest("hex");
        const sourceKey = `${String(source.source_table)}:${String(source.source_id)}`;
        await saveMapping(tx, "discount_code_events", sourceKey, orgId, disposition, sourceFingerprint);
        await addCount(counts, "discount_code_events", disposition.status);
      }

      await processRows(
        tx,
        "fee_assignments",
        feeAssignmentRows,
        counts,
        pendingDeletionProfileIds,
        deletedProfileIds,
        feeAssignmentConflictIndex,
      );
      await processRows(
        tx,
        "discounts_applied",
        appliedDiscountRows,
        counts,
        pendingDeletionProfileIds,
        deletedProfileIds,
        appliedDiscountConflictIndex,
      );
      await processRows(
        tx,
        "scholarships",
        scholarshipRows,
        counts,
        pendingDeletionProfileIds,
        deletedProfileIds,
        scholarshipConflictIndex,
      );
      await processRows(tx, "pricing_windows", pricingWindowRows, counts, pendingDeletionProfileIds, deletedProfileIds);
      await processRows(tx, "dues_payments", lineItemRows, counts, pendingDeletionProfileIds, deletedProfileIds);

      const eventTotals = await tx<BackfillReport["eventTotals"]>`
        SELECT org_id, event_id, count(*)::int AS line_count, sum(total)::text AS total
        FROM public.dues_payments WHERE event_id IS NOT NULL AND (${orgId ?? null}::uuid IS NULL OR org_id = ${orgId ?? null})
        GROUP BY org_id, event_id ORDER BY org_id, event_id`;
      const unresolvedRows = await tx<{ count: number }[]>`
        SELECT count(*)::int AS count FROM public.event_migration_mappings
        WHERE status = 'unresolved' AND (${orgId ?? null}::uuid IS NULL OR org_id = ${orgId ?? null})`;
      const unresolvedMappings = Number(unresolvedRows[0]?.count ?? 0);
      report = {
        mappings: structuredClone(counts),
        eventTotals,
        cutover: { ready: unresolvedMappings === 0, unresolvedMappings },
      };
      if (!apply) throw rollbackDryRun;
    });
  } catch (error) {
    if (error !== rollbackDryRun) throw error;
  }
  return report;
}

async function main() {
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: Operator-run migration target is selected explicitly.
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("Set DATABASE_URL to the isolated rehearsal or approved deployment target.");
  const apply = process.argv.includes("--apply");
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: Applying requires explicit operator opt-in.
  if (apply && process.env.ALLOW_EVENT_FINANCIAL_BACKFILL !== "1") {
    throw new Error("Applying requires ALLOW_EVENT_FINANCIAL_BACKFILL=1 after source preflight and quiescence.");
  }
  const database = postgres(databaseUrl, { max: 1, prepare: false, idle_timeout: 5 });
  try {
    const report = await backfillEventFinances(database, apply);
    process.stdout.write(`${JSON.stringify({ mode: apply ? "apply" : "dry-run-rolled-back", report }, null, 2)}\n`);
    if (!report.cutover.ready) process.exitCode = 2;
  } finally {
    await database.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
