import postgres, { type Sql, type TransactionSql } from "postgres";

import { inEventBackfillTransaction } from "./event-backfill-transaction";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const dryRunRollback = new Error("EVENT_OPERATIONS_BACKFILL_DRY_RUN");

interface Row {
  id: string;
  org_id: string;
  source_json: string;
  [key: string]: unknown;
}

interface Count {
  mapped: number;
  unresolved: number;
  excluded: number;
}

type Status = keyof Count;

const APPLICATION_DELETION_SCRUB_FIELDS = [
  "why_join",
  "burning_man_experience",
  "interviewer_notes",
  "rejection_reason",
  "shelter_mates",
  "build_skills",
  "interview_red_flags",
  "socials",
  "custom_fields",
  "commitment_values",
  "tags",
] as const;

function sourceFingerprint(row: Row, table: string): string {
  const { event_id: _eventId, updated_at: _updatedAt, source_json: _sourceJson, ...source } = row;
  if (table === "applications") {
    for (const field of APPLICATION_DELETION_SCRUB_FIELDS) delete source[field];
  }
  return createHash("sha256").update(JSON.stringify(source)).digest("hex");
}

async function sourceRows(tx: TransactionSql, table: "applications" | "documents" | "admin_teams" | "important_dates") {
  return tx<
    Row[]
  >`SELECT source.*, to_jsonb(source)::text AS source_json FROM ${tx(table)} AS source ORDER BY source.org_id, source.id`;
}

async function eventForYear(tx: TransactionSql, orgId: string, year: number) {
  const rows = await tx<{ target_event_id: string | null }[]>`
    SELECT target_event_id FROM public.event_migration_mappings
    WHERE source_table = 'camp_years' AND org_id = ${orgId} AND source_key = ${String(year)}`;
  // An unresolved lifecycle can still have an exact, tenant-scoped candidate event.
  // Operations can retain that identity while the lifecycle blocker remains open.
  return rows[0]?.target_event_id ?? null;
}

async function saveMapping(
  tx: TransactionSql,
  table: string,
  key: string,
  orgId: string,
  eventId: string | null,
  status: Status,
  reason: string | null,
  fingerprint: string,
) {
  await tx`
    INSERT INTO public.event_migration_mappings (
      source_table, source_key, org_id, target_table, target_event_id,
      target_participation_event_id, target_participation_id, status,
      blocking_reason, source_fingerprint
    ) VALUES (
      ${table}, ${key}, ${orgId}, 'events', ${eventId}, NULL, NULL,
      ${status}, ${reason}, ${fingerprint}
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

async function assertSourceUnchanged(
  tx: TransactionSql,
  table: string,
  key: string,
  orgId: string,
  fingerprint: string,
  eventId: string | null,
) {
  const previous = await tx<{ source_fingerprint: string; status: string; target_event_id: string | null }[]>`
    SELECT source_fingerprint, status, target_event_id FROM public.event_migration_mappings
    WHERE source_table = ${table} AND org_id = ${orgId} AND source_key = ${key} FOR UPDATE`;
  if (previous[0] && previous[0].status !== "unresolved") {
    if (previous[0].source_fingerprint !== fingerprint) {
      throw new Error(`Source changed after mapping: ${table}/${orgId}/${key}`);
    }
    if (previous[0].status === "mapped" && previous[0].target_event_id !== eventId) {
      throw new Error(`Target event changed after mapping: ${table}/${orgId}/${key}`);
    }
  }
}

async function mapRow(
  tx: TransactionSql,
  table: "applications" | "documents" | "admin_teams" | "important_dates",
  row: Row,
): Promise<{ status: Status; reason: string | null; eventId: string | null }> {
  const orgId = String(row.org_id);
  const existingEventId = row.event_id ? String(row.event_id) : null;
  const year = Number(row.year);

  if (existingEventId) {
    const matches = await tx<{ exists: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM public.events WHERE org_id = ${orgId} AND id = ${existingEventId}) AS exists`;
    if (!matches[0]?.exists)
      return { status: "unresolved", reason: "existing_event_reference_not_found_in_org", eventId: existingEventId };
    const yearEventId = Number.isInteger(year) ? await eventForYear(tx, orgId, year) : null;
    if (yearEventId && yearEventId !== existingEventId && table !== "applications") {
      return {
        status: "unresolved",
        reason: "existing_event_reference_conflicts_with_annual_provenance",
        eventId: existingEventId,
      };
    }
    return { status: "mapped", reason: null, eventId: existingEventId };
  }

  if (table === "important_dates" && row.category === "dues") {
    return { status: "excluded", reason: "organization_wide_dues_date", eventId: null };
  }
  if (table === "important_dates" && !["event", "tickets", "documents", "system"].includes(String(row.category))) {
    return { status: "unresolved", reason: "important_date_scope_is_ambiguous", eventId: null };
  }
  if (table === "documents" && row.document_type === "resource") {
    return { status: "excluded", reason: "reusable_organization_resource", eventId: null };
  }
  if (table === "documents" && !["required", "waiver", "culture_contract"].includes(String(row.document_type))) {
    return { status: "excluded", reason: "reusable_organization_document", eventId: null };
  }

  const yearEventId = Number.isInteger(year) ? await eventForYear(tx, orgId, year) : null;
  if (!yearEventId)
    return { status: "unresolved", reason: "camp_year_event_mapping_missing_or_unresolved", eventId: null };
  if (table === "applications") {
    const existingTarget = await tx<{ id: string }[]>`
      SELECT id FROM public.applications
      WHERE org_id = ${orgId} AND event_id = ${yearEventId} AND user_id = ${String(row.user_id)}
        AND id <> ${String(row.id)}
      LIMIT 1`;
    if (existingTarget.length > 0) {
      return {
        status: "unresolved",
        reason: "event_application_target_already_exists_for_profile",
        eventId: yearEventId,
      };
    }
    const conflictingParent = await tx<{ id: string }[]>`
      SELECT d.id
      FROM public.document_signatures s
      JOIN public.documents d ON d.org_id = s.org_id AND d.id = s.document_id
      WHERE s.org_id = ${orgId} AND s.application_id = ${String(row.id)}
        AND (
          (d.event_id IS NOT NULL AND d.event_id <> ${yearEventId})
          OR (s.event_id IS NOT NULL AND s.event_id <> COALESCE(d.event_id, ${yearEventId}))
        )
      LIMIT 1`;
    if (conflictingParent.length > 0) {
      return {
        status: "unresolved",
        reason: "application_document_parent_event_conflict",
        eventId: yearEventId,
      };
    }
  }
  return { status: "mapped", reason: null, eventId: yearEventId };
}

async function recordCount(counts: Record<string, Count>, table: string, status: Status) {
  counts[table] ??= { mapped: 0, unresolved: 0, excluded: 0 };
  counts[table][status] += 1;
}

export async function backfillEventOperations(database: Sql | TransactionSql, apply = false) {
  const counts: Record<string, Count> = {};
  try {
    await inEventBackfillTransaction(database, apply, async (tx) => {
      await tx`LOCK TABLE public.applications, public.public_application_submission_receipts,
        public.documents, public.document_signatures, public.admin_teams, public.important_dates,
        public.events, public.event_migration_mappings IN SHARE ROW EXCLUSIVE MODE`;
      const deletionProfiles = await tx<{ profile_id: string; status: string }[]>`
        SELECT DISTINCT unnest(profile_ids)::text AS profile_id, status FROM public.account_deletions`;
      const pendingDeletionProfileIds = new Set(
        deletionProfiles.filter((row) => row.status !== "completed").map((row) => String(row.profile_id)),
      );
      const deletedProfileIds = new Set(
        deletionProfiles.filter((row) => row.status === "completed").map((row) => String(row.profile_id)),
      );
      const guardedSignatureProfileIds = [...pendingDeletionProfileIds, ...deletedProfileIds];
      const guardedSignatureApplications = await tx<{ application_id: string }[]>`
        SELECT DISTINCT application_id FROM public.document_signatures
        WHERE application_id IS NOT NULL AND user_id::text = ANY(${guardedSignatureProfileIds})`;
      const guardedSignatureApplicationIds = new Set(
        guardedSignatureApplications.map((row) => String(row.application_id)),
      );
      const pendingSignerDocuments = await tx<{ document_id: string }[]>`
        SELECT DISTINCT s.document_id FROM public.document_signatures s
        LEFT JOIN public.applications a ON a.org_id = s.org_id AND a.id = s.application_id
        WHERE s.user_id::text = ANY(${Array.from(pendingDeletionProfileIds)})
          OR a.user_id::text = ANY(${Array.from(pendingDeletionProfileIds)})`;
      const pendingSignerDocumentIds = new Set(pendingSignerDocuments.map((row) => String(row.document_id)));
      const deletedSignerDocuments = await tx<{ document_id: string }[]>`
        SELECT DISTINCT s.document_id FROM public.document_signatures s
        LEFT JOIN public.applications a ON a.org_id = s.org_id AND a.id = s.application_id
        GROUP BY s.org_id, s.document_id
        HAVING count(*) FILTER (WHERE
          s.user_id::text = ANY(${Array.from(deletedProfileIds)})
          OR a.user_id::text = ANY(${Array.from(deletedProfileIds)})) > 0
          AND count(*) FILTER (WHERE
            s.user_id::text = ANY(${Array.from(deletedProfileIds)})
            OR a.user_id::text = ANY(${Array.from(deletedProfileIds)})) = count(*)`;
      const deletedSignerDocumentIds = new Set(deletedSignerDocuments.map((row) => String(row.document_id)));
      const guardedSignerDocuments = await tx<{ document_id: string }[]>`
        SELECT DISTINCT s.document_id FROM public.document_signatures s
        LEFT JOIN public.applications a ON a.org_id = s.org_id AND a.id = s.application_id
        WHERE s.user_id::text = ANY(${guardedSignatureProfileIds})
          OR a.user_id::text = ANY(${guardedSignatureProfileIds})`;
      const guardedSignerDocumentIds = new Set(guardedSignerDocuments.map((row) => String(row.document_id)));

      const sharedWaivers = await tx<{ document_id: string }[]>`
        SELECT s.document_id
        FROM public.document_signatures s
        JOIN public.applications a ON a.org_id = s.org_id AND a.id = s.application_id
        JOIN public.documents d ON d.org_id = s.org_id AND d.id = s.document_id
        LEFT JOIN public.event_migration_mappings annual
          ON annual.source_table = 'camp_years' AND annual.org_id = a.org_id AND annual.source_key = a.year::text
        GROUP BY s.org_id, s.document_id
        HAVING count(DISTINCT COALESCE(a.event_id, annual.target_event_id)) FILTER
          (WHERE COALESCE(a.event_id, annual.target_event_id) IS NOT NULL) > 1`;
      const sharedWaiverIds = new Set(sharedWaivers.map((row) => String(row.document_id)));
      const singleEventDocuments = await tx<{ document_id: string; target_event_id: string }[]>`
        SELECT s.document_id, min(COALESCE(a.event_id, annual.target_event_id)::text)::uuid AS target_event_id
        FROM public.document_signatures s
        JOIN public.applications a ON a.org_id = s.org_id AND a.id = s.application_id
        LEFT JOIN public.event_migration_mappings annual
          ON annual.source_table = 'camp_years' AND annual.org_id = a.org_id AND annual.source_key = a.year::text
        GROUP BY s.org_id, s.document_id
        HAVING count(*) = count(COALESCE(a.event_id, annual.target_event_id))
          AND count(DISTINCT COALESCE(a.event_id, annual.target_event_id)) = 1`;
      const incompleteSignatureDocuments = await tx<{ document_id: string }[]>`
        SELECT s.document_id
        FROM public.document_signatures s
        JOIN public.applications a ON a.org_id = s.org_id AND a.id = s.application_id
        LEFT JOIN public.event_migration_mappings annual
          ON annual.source_table = 'camp_years' AND annual.org_id = a.org_id AND annual.source_key = a.year::text
        GROUP BY s.org_id, s.document_id
        HAVING count(*) <> count(COALESCE(a.event_id, annual.target_event_id))`;
      const signatureEventByDocument = new Map(
        singleEventDocuments.map((row) => [String(row.document_id), String(row.target_event_id)]),
      );
      const incompleteSignatureDocumentIds = new Set(
        incompleteSignatureDocuments.map((row) => String(row.document_id)),
      );

      for (const table of ["applications", "documents", "admin_teams", "important_dates"] as const) {
        const rows = await sourceRows(tx, table);
        for (const row of rows) {
          const orgId = String(row.org_id);
          const key = String(row.id);
          const fingerprint = sourceFingerprint(row, table);
          const deletedProfile = table === "applications" && deletedProfileIds.has(String(row.user_id));
          const pendingDeletion = table === "applications" && pendingDeletionProfileIds.has(String(row.user_id));
          const pendingSignerDocument = table === "documents" && pendingSignerDocumentIds.has(key);
          const deletedSignerDocument = table === "documents" && deletedSignerDocumentIds.has(key);
          const guardedSignerDocument = table === "documents" && guardedSignerDocumentIds.has(key);
          const guardedSignatureApplication = table === "applications" && guardedSignatureApplicationIds.has(key);
          await assertSourceUnchanged(tx, table, key, orgId, fingerprint, row.event_id ? String(row.event_id) : null);
          const signatureEventId = table === "documents" ? signatureEventByDocument.get(key) : undefined;

          const eventOwnedDocument =
            table === "documents" && ["required", "waiver", "culture_contract"].includes(String(row.document_type));
          const mappedResult =
            eventOwnedDocument && !row.event_id && incompleteSignatureDocumentIds.has(key)
              ? {
                  status: "unresolved" as const,
                  reason: "document_signature_event_provenance_incomplete",
                  eventId: null,
                }
              : table === "documents" && !row.event_id && sharedWaiverIds.has(key)
                ? { status: "excluded" as const, reason: "document_reused_across_events", eventId: null }
                : table === "documents" &&
                    (!row.event_id || String(row.event_id) === signatureEventId) &&
                    ["required", "waiver", "culture_contract"].includes(String(row.document_type)) &&
                    signatureEventId
                  ? { status: "mapped" as const, reason: null, eventId: signatureEventId }
                  : await mapRow(tx, table, row);
          const reusableOrSharedDocument =
            table === "documents" &&
            mappedResult.status === "excluded" &&
            [
              "document_reused_across_events",
              "reusable_organization_document",
              "reusable_organization_resource",
            ].includes(mappedResult.reason ?? "");
          const result = reusableOrSharedDocument
            ? mappedResult
            : pendingDeletion
              ? {
                  status: "unresolved" as const,
                  reason: "application_profile_account_deletion_pending",
                  eventId: mappedResult.eventId,
                }
              : pendingSignerDocument
                ? {
                    status: "unresolved" as const,
                    reason: "document_signer_account_deletion_pending",
                    eventId: mappedResult.eventId,
                  }
                : deletedProfile || deletedSignerDocument
                  ? {
                      status: "excluded" as const,
                      reason: deletedProfile
                        ? "application_profile_account_deleted"
                        : "document_signer_account_deleted",
                      eventId: null,
                    }
                  : guardedSignatureApplication &&
                      mappedResult.status === "mapped" &&
                      row.event_id !== mappedResult.eventId
                    ? {
                        status: "unresolved" as const,
                        reason: "application_has_account_deletion_guarded_signature",
                        eventId: mappedResult.eventId,
                      }
                    : guardedSignerDocument
                      ? row.event_id && mappedResult.status === "mapped" && row.event_id === mappedResult.eventId
                        ? mappedResult
                        : {
                            status: "unresolved" as const,
                            reason: "document_has_account_deletion_guarded_signature",
                            eventId: mappedResult.eventId,
                          }
                      : mappedResult;
          if (result.status === "mapped") {
            if (
              table === "applications" ||
              table === "documents" ||
              table === "admin_teams" ||
              table === "important_dates"
            ) {
              if (row.event_id !== result.eventId) {
                await tx`UPDATE ${tx(table)} SET event_id = ${result.eventId} WHERE org_id = ${orgId} AND id = ${key}`;
              }
            }
          }
          await saveMapping(tx, table, key, orgId, result.eventId, result.status, result.reason, fingerprint);
          await recordCount(counts, table, result.status);
        }
      }

      const receipts = await tx<Row[]>`
        SELECT r.*, to_jsonb(r)::text AS source_json, a.id AS matched_application_id,
          a.year AS application_year, a.event_id AS application_event_id,
          application_mapping.status AS application_mapping_status
        FROM public.public_application_submission_receipts r
        LEFT JOIN public.applications a ON a.org_id = r.org_id AND a.id = r.application_id
        LEFT JOIN public.event_migration_mappings application_mapping
          ON application_mapping.source_table = 'applications' AND application_mapping.org_id = a.org_id
          AND application_mapping.source_key = a.id::text
        ORDER BY r.org_id, r.submission_key`;
      for (const row of receipts) {
        const orgId = String(row.org_id);
        const key = String(row.submission_key);
        const eventId = row.application_event_id ? String(row.application_event_id) : null;
        const yearConflict =
          row.application_year !== null && Number(row.application_year) !== Number(row.accepted_year);
        const parentExcluded = row.application_mapping_status === "excluded";
        const status: Status = parentExcluded ? "excluded" : eventId && !yearConflict ? "mapped" : "unresolved";
        const mappingEventId = status === "excluded" ? null : eventId;
        const reason = parentExcluded
          ? "receipt_parent_application_excluded"
          : !row.matched_application_id
            ? "receipt_application_record_missing"
            : yearConflict
              ? "receipt_accepted_year_conflicts_with_application"
              : !eventId
                ? "application_event_mapping_missing"
                : null;
        const fingerprint = createHash("sha256")
          .update(
            JSON.stringify({
              org_id: row.org_id,
              submission_key: row.submission_key,
              application_id: row.application_id,
              accepted_year: row.accepted_year,
              payload_hash: row.payload_hash,
            }),
          )
          .digest("hex");
        const currentEventId = row.event_id ? String(row.event_id) : null;
        await assertSourceUnchanged(
          tx,
          "public_application_submission_receipts",
          key,
          orgId,
          fingerprint,
          currentEventId,
        );
        if (status === "mapped") {
          await tx`UPDATE public.public_application_submission_receipts SET event_id = ${eventId}
            WHERE org_id = ${orgId} AND submission_key = ${key}`;
        }
        await saveMapping(
          tx,
          "public_application_submission_receipts",
          key,
          orgId,
          mappingEventId,
          status,
          reason,
          fingerprint,
        );
        await recordCount(counts, "public_application_submission_receipts", status);
      }

      const signatures = await tx<Row[]>`
        SELECT s.*, to_jsonb(s)::text AS source_json,
          d.id AS matched_document_id, d.event_id AS document_event_id,
          a.id AS matched_application_id, a.event_id AS application_event_id, a.user_id AS application_user_id
        FROM public.document_signatures s
        LEFT JOIN public.documents d ON d.org_id = s.org_id AND d.id = s.document_id
        LEFT JOIN public.applications a ON a.org_id = s.org_id AND a.id = s.application_id
        ORDER BY s.org_id, s.id`;
      for (const row of signatures) {
        const orgId = String(row.org_id);
        const missingParent = !row.matched_document_id || (row.application_id && !row.matched_application_id);
        const documentEventId = row.document_event_id ? String(row.document_event_id) : null;
        const applicationEventId = row.application_event_id ? String(row.application_event_id) : null;
        const consistent = !documentEventId || !applicationEventId || documentEventId === applicationEventId;
        const eventId = consistent ? (documentEventId ?? applicationEventId) : null;
        const docMapping = row.matched_document_id
          ? await tx<
              { status: string; blocking_reason: string | null }[]
            >`SELECT status, blocking_reason FROM public.event_migration_mappings
              WHERE source_table = 'documents' AND org_id = ${orgId} AND source_key = ${String(row.document_id)}`
          : [];
        const reusableSignature =
          docMapping[0]?.status === "excluded" &&
          [
            "document_reused_across_events",
            "reusable_organization_resource",
            "reusable_organization_document",
          ].includes(String(docMapping[0]?.blocking_reason)) &&
          !row.application_id;
        const uniqueConflict =
          eventId && row.user_id
            ? await tx<{ id: string }[]>`
              SELECT id FROM public.document_signatures
              WHERE org_id = ${orgId} AND document_id = ${String(row.document_id)}
                AND user_id = ${String(row.user_id)} AND event_id = ${eventId}
                AND id <> ${String(row.id)} LIMIT 1`
            : [];
        const pendingDeletion =
          pendingDeletionProfileIds.has(String(row.user_id)) ||
          pendingDeletionProfileIds.has(String(row.application_user_id));
        const deletedProfile =
          deletedProfileIds.has(String(row.user_id)) || deletedProfileIds.has(String(row.application_user_id));
        const status: Status = pendingDeletion
          ? "unresolved"
          : deletedProfile
            ? "excluded"
            : reusableSignature
              ? "excluded"
              : uniqueConflict.length > 0
                ? "unresolved"
                : missingParent || !consistent || !eventId
                  ? "unresolved"
                  : "mapped";
        const reason = pendingDeletion
          ? "signature_profile_account_deletion_pending"
          : deletedProfile
            ? "signature_profile_account_deleted"
            : reusableSignature
              ? "signature_on_reusable_organization_document"
              : uniqueConflict.length > 0
                ? "signature_target_unique_conflict"
                : missingParent
                  ? "signature_parent_record_missing"
                  : !consistent
                    ? "signature_document_and_application_events_conflict"
                    : !eventId
                      ? "signature_parent_event_mapping_missing"
                      : null;
        const fingerprint = createHash("sha256")
          .update(
            JSON.stringify({
              id: row.id,
              org_id: row.org_id,
              document_id: row.document_id,
              application_id: row.application_id,
              user_id: row.user_id,
              signed_at: row.signed_at,
              signed_content: row.signed_content,
              signed_pdf_path: row.signed_pdf_path,
              documenso_document_id: row.documenso_document_id,
              signature_image_path: row.signature_image_path,
              signature_type: row.signature_type,
              signer_name: row.signer_name,
            }),
          )
          .digest("hex");
        await assertSourceUnchanged(
          tx,
          "document_signatures",
          String(row.id),
          orgId,
          fingerprint,
          row.event_id ? String(row.event_id) : null,
        );
        if (status === "mapped" && eventId && !missingParent && row.event_id !== eventId)
          await tx`UPDATE public.document_signatures SET event_id = ${eventId} WHERE org_id = ${orgId} AND id = ${String(row.id)}`;
        const mappingEventId = status === "excluded" ? null : eventId;
        await saveMapping(
          tx,
          "document_signatures",
          String(row.id),
          orgId,
          mappingEventId,
          status,
          reason,
          fingerprint,
        );
        await recordCount(counts, "document_signatures", status);
      }

      if (!apply) throw dryRunRollback;
    });
  } catch (error) {
    if (error !== dryRunRollback) throw error;
  }
  return counts;
}

async function main() {
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: Operator-run migration target is selected explicitly.
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("Set DATABASE_URL to an isolated database or approved deployment target.");
  const apply = process.argv.includes("--apply");
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: Applying requires explicit operator opt-in.
  if (apply && process.env.ALLOW_EVENT_OPERATIONS_BACKFILL !== "1") {
    throw new Error("Applying requires ALLOW_EVENT_OPERATIONS_BACKFILL=1 after source preflight and quiescence.");
  }
  const database = postgres(databaseUrl, { max: 1, prepare: false, idle_timeout: 5 });
  try {
    const report = await backfillEventOperations(database, apply);
    process.stdout.write(`${JSON.stringify({ mode: apply ? "apply" : "dry-run-rolled-back", report }, null, 2)}\n`);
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
