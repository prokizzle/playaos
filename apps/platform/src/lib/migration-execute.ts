/**
 * The concrete {@link RunnerPorts} for the migration execute step (PLA-838 / 207c): the real source
 * PostgREST reader, the Drizzle dynamic writer (conflict-ignore), and the PLA-836 id-map wiring the
 * unit-testable runner core (PLA-837) is parameterized over. Server-only — it holds the source
 * service-role key and writes with the RLS-bypassing `dbAdmin` client.
 */

import "server-only";

import {
  appConfig,
  applicationAuditLogs,
  applications,
  availabilityOverrides,
  bikeInventory,
  bikeRentals,
  bikeTypes,
  bookingLinks,
  checklistCategories,
  checklistItems,
  containers,
  dbAdmin,
  deviceTokens,
  discountCodes,
  discountsApplied,
  dismissedDuplicates,
  documentSignatures,
  documents,
  duesPayments,
  emailBroadcastRecipients,
  emailBroadcasts,
  emailLogs,
  feeAssignments,
  feeTiers,
  givebutterTierMappings,
  givebutterWidgets,
  globalAccounts,
  importantDates,
  interviewBookings,
  interviewerAvailability,
  interviewers,
  meetingDateOptions,
  meetingRsvps,
  meetings,
  memberTagAssignments,
  memberTags,
  organizations,
  packingItemPlacements,
  packingItemStatus,
  packingListCategories,
  packingListItems,
  payments,
  personalItems,
  playaResources,
  profileCalendarFeedTokens,
  profiles,
  refundEvents,
  sapAllocations,
  sapAssignments,
  sapDayAllocations,
  scholarships,
  shelterAssignments,
  shelterPayerRequests,
  shelters,
  shiftSignups,
  shifts,
  shiftTypes,
  type Tx,
} from "@playa-os/db";
import { assertEventsWritable } from "@playa-os/portal-data/org/event-writable";
import { lockOrgKeyShare, lockOrgYearOwnership } from "@playa-os/portal-data/participation/org-lock";
import { campYearEvent } from "@playa-os/portal-data/settings/camp-year-event";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { buildSupabaseUserMetadata, isDuplicateSupabaseUserError } from "@playa-os/portal-infra/supabase/admin";
import { createServiceClient } from "@playa-os/portal-infra/supabase/server";
import { and, eq, getTableColumns, inArray, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

import {
  provisionCampYearsForImport,
  resolveCampYearsForImport,
  writeImportedCampYearRows,
} from "./migration-camp-years";
import { toDrizzleRow } from "./migration-column-remap";
import { loadLookup as loadIdMap, recordMappings as recordIdMap } from "./migration-id-map";
import { type IdMapWrite, insertedEntries } from "./migration-id-map-write";
import type { TargetTableName } from "./migration-mapping-types";
import type { OrphanMember, RunnerPorts, SourceRow, TargetRow } from "./migration-runner";
import type { MigrationSessionPayload } from "./migration-session";
import { migrationSourceFetch, normalizeSourceUrl, parseContentRangeCount } from "./migration-source";
import { changedYears, ownsEventColumn } from "./migration-year-event";

/** Targets the dynamic insert never writes: `member_camp_years` goes through the participation writer. */
type DirectTargetTableName = Exclude<TargetTableName, "member_camp_years">;

/** Maps each directly written plan target table to its Drizzle table for the dynamic insert. */
const TARGET_TABLES: Record<DirectTargetTableName, PgTable> = {
  profiles,
  profile_calendar_feed_tokens: profileCalendarFeedTokens,
  applications,
  payments,
  dues_payments: duesPayments,
  shelters,
  shelter_assignments: shelterAssignments,
  shelter_payer_requests: shelterPayerRequests,
  fee_tiers: feeTiers,
  fee_assignments: feeAssignments,
  givebutter_widgets: givebutterWidgets,
  givebutter_tier_mappings: givebutterTierMappings,
  important_dates: importantDates,
  packing_list_categories: packingListCategories,
  packing_list_items: packingListItems,
  containers,
  packing_item_placements: packingItemPlacements,
  packing_item_status: packingItemStatus,
  personal_items: personalItems,
  checklist_categories: checklistCategories,
  checklist_items: checklistItems,
  member_tags: memberTags,
  member_tag_assignments: memberTagAssignments,
  documents,
  document_signatures: documentSignatures,
  shift_types: shiftTypes,
  shifts,
  shift_signups: shiftSignups,
  interviewers,
  interviewer_availability: interviewerAvailability,
  availability_overrides: availabilityOverrides,
  booking_links: bookingLinks,
  interview_bookings: interviewBookings,
  meetings,
  meeting_date_options: meetingDateOptions,
  meeting_rsvps: meetingRsvps,
  discount_codes: discountCodes,
  scholarships,
  refund_events: refundEvents,
  playa_resources: playaResources,
  sap_allocations: sapAllocations,
  sap_assignments: sapAssignments,
  sap_day_allocations: sapDayAllocations,
  bike_types: bikeTypes,
  bike_inventory: bikeInventory,
  bike_rentals: bikeRentals,
  email_broadcasts: emailBroadcasts,
  email_logs: emailLogs,
  email_broadcast_recipients: emailBroadcastRecipients,
  device_tokens: deviceTokens,
  dismissed_duplicates: dismissedDuplicates,
  app_config: appConfig,
  application_audit_logs: applicationAuditLogs,
  discounts_applied: discountsApplied,
};

const PACKING_TARGETS = ["containers", "packing_item_placements", "personal_items", "packing_item_status"] as const;

function isPackingTarget(target: TargetTableName): target is (typeof PACKING_TARGETS)[number] {
  return (PACKING_TARGETS as readonly string[]).includes(target);
}

/** Source rows are paged in at this size; target rows are inserted in chunks this big. */
const PAGE_SIZE = 1000;
const WRITE_CHUNK = 500;
/** Runaway guard: stop paginating a single source table past this many pages (PAGE_SIZE rows each). */
const MAX_PAGES = 100_000;

/**
 * Build the real {@link RunnerPorts}: source PostgREST read + Drizzle write + PLA-836 id-map. The
 * `session` is the opened (decrypted) migration session — its `projectUrl` is re-validated here so a
 * tampered handle can't redirect the read. `signal` (the request's) aborts in-flight source reads when
 * the client disconnects, complementing the runner's between-table abort check.
 */
export function createRunnerPorts(session: MigrationSessionPayload, signal?: AbortSignal): RunnerPorts {
  const baseUrl = normalizeSourceUrl(session.projectUrl);
  if (!baseUrl) throw new Error("The migration source URL is not a valid Supabase project URL.");
  const { orgId, serviceRoleKey } = session;

  return {
    resolvePackingItemSlug: async (kind, targetId, accountId) => {
      if (kind === "personal") {
        const [item] = await dbAdmin
          .select({ id: personalItems.id, overridesSlug: personalItems.overridesSlug })
          .from(personalItems)
          .where(and(eq(personalItems.id, targetId), eq(personalItems.supabaseUserId, accountId)));
        if (!item) throw new Error("Imported personal item does not belong to the mapped account");
        return item.overridesSlug ?? `me:${item.id}`;
      }
      const [item] = await dbAdmin
        .select({ id: packingListItems.id, overridesSlug: packingListItems.overridesSlug })
        .from(packingListItems)
        .where(and(eq(packingListItems.id, targetId), eq(packingListItems.orgId, orgId)));
      if (!item) throw new Error("Imported camp item is outside the target organization");
      return item.overridesSlug ?? `camp:${item.id}`;
    },
    validatePackingOwner: async (supabaseUserId, containerId) => {
      await dbAdmin.transaction((tx) => validatePackingOwner(tx, orgId, supabaseUserId, containerId));
    },
    writeMappedRows: async (target, rows, mapKey, entries) => {
      if (!isPackingTarget(target)) throw new Error("Atomic global writer only supports packing targets");
      return dbAdmin.transaction(async (tx) => {
        for (const row of rows) {
          if (
            typeof row.supabase_user_id !== "string" ||
            (target === "packing_item_placements" && typeof row.container_id !== "string")
          )
            throw new Error("Global packing requires account and container identities");
          await validatePackingOwner(
            tx,
            orgId,
            row.supabase_user_id,
            typeof row.container_id === "string" ? row.container_id : undefined,
          );
        }
        const ids: string[] = [];
        for (let offset = 0; offset < rows.length; offset += WRITE_CHUNK)
          ids.push(...(await insertChunk(tx, TARGET_TABLES[target], rows.slice(offset, offset + WRITE_CHUNK), true)));
        await recordIdMap(
          tx,
          orgId,
          entries.map((entry) => ({ ...entry, sourceTable: mapKey })),
        );
        return ids;
      });
    },
    resolveYearEvent: (year) => campYearEvent(dbAdmin, orgId, year),
    loadFeeTierEvents: async (tierIds) => {
      const tiers = await dbAdmin
        .select({ id: feeTiers.id, eventId: feeTiers.eventId })
        .from(feeTiers)
        .where(and(eq(feeTiers.orgId, orgId), inArray(feeTiers.id, [...tierIds])));
      return new Map(tiers.map((tier) => [tier.id, tier.eventId]));
    },
    provisionCampYears: () =>
      provisionCampYearsForImport(orgId, (table) => readSourceRows(baseUrl, serviceRoleKey, table, signal)),
    resolveCampYears: () => resolveCampYearsForImport(orgId),
    validateBaseDuesTier: async (feeTierId, year) => {
      const tier = await dbAdmin.query.feeTiers.findFirst({
        where: and(
          eq(feeTiers.id, feeTierId),
          eq(feeTiers.orgId, orgId),
          eq(feeTiers.name, "base_dues"),
          eq(feeTiers.year, year),
          eq(feeTiers.isActive, true),
        ),
      });
      if (!tier)
        throw new Error(`The imported base dues fee tier is not this organization's active base_dues tier for ${year}`);
    },
    mergeContractTemplate: async (template) => {
      await dbAdmin.transaction(async (tx) => {
        const [org] = await tx
          .select({ settings: organizations.settings })
          .from(organizations)
          .where(eq(organizations.id, orgId))
          .for("update");
        if (!org) throw new Error("Target organization not found");
        const settings =
          org.settings && typeof org.settings === "object" && !Array.isArray(org.settings) ? org.settings : {};
        const existing =
          "contractTemplate" in settings &&
          settings.contractTemplate &&
          typeof settings.contractTemplate === "object" &&
          !Array.isArray(settings.contractTemplate)
            ? settings.contractTemplate
            : {};
        await tx
          .update(organizations)
          .set({ settings: { ...settings, contractTemplate: { ...existing, ...template } } })
          .where(eq(organizations.id, orgId));
      });
    },
    readSource: (sourceTable) => readSourceRows(baseUrl, serviceRoleKey, sourceTable, signal),
    writeRows: (targetTable, rows, idMap) => writeTargetRows(orgId, targetTable, rows, idMap),
    writeCampYearRows: (rows, mapKey) =>
      writeImportedCampYearRows(orgId, rows, mapKey, (table) => readSourceRows(baseUrl, serviceRoleKey, table, signal)),
    writeYearEventRows: async (table, rows, idMap, guards, years) => {
      const checked = rows.map((row, i) => guards?.[i] ?? [row.event_id]);
      let archivedEventIds: string[] = [];
      let changed: number[] = [];
      const insertedIds = await writeTargetRows(orgId, table, rows, idMap, async (tx) => {
        // Year ownership first: every camp-year mapping writer takes it, so the years re-read here
        // stay as read until this insert commits.
        await lockOrgYearOwnership(tx, orgId);
        changed = await changedYears(years ?? [], (year) => campYearEvent(tx, orgId, year));
        archivedEventIds = await lockRowEvents(tx, orgId, checked.flat());
        return rows.filter((_row, i) => {
          const year = years?.[i]?.year;
          if (year !== undefined && changed.includes(year)) return false;
          return !checked[i]?.some((id) => archivedEventIds.includes(String(id)));
        });
      });
      return { insertedIds, archivedEventIds, changedYears: changed };
    },
    loadLookup: (mapKey) => dbAdmin.transaction((tx) => loadIdMap(tx, orgId, mapKey)),
    provisionAuthUsers: (members) => provisionAuthUsers(orgId, members),
  };
}

/** Only a membership in the migration's target org can provision an account-owned row. */
async function validatePackingOwner(tx: Tx, orgId: string, accountId: string, containerId?: string): Promise<void> {
  const [profile] = await tx
    .select({ email: profiles.email })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.supabaseUserId, accountId)))
    .limit(1);
  if (!profile) throw new Error("Packing owner has no imported membership in the target organization");
  await tx
    .insert(globalAccounts)
    .values({ id: accountId, email: profile.email })
    .onConflictDoNothing({ target: globalAccounts.id });
  if (containerId) {
    const [container] = await tx
      .select({ id: containers.id })
      .from(containers)
      .where(and(eq(containers.id, containerId), eq(containers.supabaseUserId, accountId)))
      .for("update");
    if (!container) throw new Error("Imported packing container does not belong to the mapped account");
  }
}

/** id-map key under which provisioned auth users are recorded, so re-runs never duplicate them. */
const AUTH_USER_MAP_KEY = "authuser:members";

/** Best-effort first/last split of a display name for Supabase user metadata. */
function splitName(name: string | null): { firstName: string; lastName: string } {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

/** A lazily-paginated email→authId cache, shared across the member loop so duplicates don't re-scan. */
interface UserEmailCache {
  byEmail: Map<string, string>;
  nextPage: number;
  exhausted: boolean;
}

/**
 * Resolve an existing auth user id by email (the duplicate-email link), paginating `admin.listUsers`
 * lazily into a shared cache so a run with many duplicates doesn't re-scan every user each time.
 * Throws on a listUsers API error — swallowing it would silently drop a member the system knows exists.
 */
async function findAuthUserIdByEmail(
  supabase: ReturnType<typeof createServiceClient>,
  email: string,
  cache: UserEmailCache,
): Promise<string | null> {
  const target = email.toLowerCase();
  if (cache.byEmail.has(target)) return cache.byEmail.get(target) ?? null;
  const perPage = 1000;
  while (!cache.exhausted) {
    const { data, error } = await supabase.auth.admin.listUsers({ page: cache.nextPage, perPage });
    if (error) throw error;
    cache.nextPage++;
    for (const u of data.users) if (u.email && u.id) cache.byEmail.set(u.email.toLowerCase(), u.id);
    if (cache.byEmail.has(target)) return cache.byEmail.get(target) ?? null;
    if (data.users.length < perPage) cache.exhausted = true;
  }
  return null;
}

/**
 * Provision (or resolve an existing) Supabase auth user for each orphan member in the TARGET project,
 * recording `sourceMemberId → authId` under {@link AUTH_USER_MAP_KEY} so re-runs reuse the ids and
 * never create duplicate `auth.users` rows (PLA-835). A member whose email already has an auth user
 * links to it; one that can't be created or resolved is left out of the map (and logged), and the
 * runner skips its profile. Uses `createServiceClient()` (the TARGET project's service role), NOT the
 * source session key.
 */
async function provisionAuthUsers(orgId: string, members: OrphanMember[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (members.length === 0) return result;

  const existing = await dbAdmin.transaction((tx) => loadIdMap(tx, orgId, AUTH_USER_MAP_KEY));
  const supabase = createServiceClient();
  const userCache: UserEmailCache = { byEmail: new Map(), nextPage: 1, exhausted: false };
  const toRecord: { sourceTable: string; sourceUuid: string; targetId: string }[] = [];

  for (const m of members) {
    const prior = existing.get(m.sourceMemberId);
    if (prior) {
      result.set(m.sourceMemberId, prior);
      continue;
    }
    const { firstName, lastName } = splitName(m.name);
    let authId: string | null = null;
    const { data, error } = await supabase.auth.admin.createUser({
      email: m.email,
      email_confirm: true,
      user_metadata: buildSupabaseUserMetadata(firstName, lastName),
      // Preserve the source auth id when the caller supplied one (`auth_provisioned`), so
      // `profiles.id = supabase_user_id = target auth id` for a fresh-target cutover. Omitted for
      // orphans, which let GoTrue generate an id.
      ...(m.desiredId ? { id: m.desiredId } : {}),
    });
    if (error) {
      if (isDuplicateSupabaseUserError(error)) {
        authId = await findAuthUserIdByEmail(supabase, m.email, userCache);
        if (!authId) {
          logError(error, {
            action: "provisionAuthUsers.duplicateNotResolved",
            extra: { email: m.email, sourceMemberId: m.sourceMemberId },
          });
        }
      } else {
        // A non-duplicate failure (bad email, rate limit, quota) — the member is skipped; surface why.
        logError(error, {
          action: "provisionAuthUsers.createUser",
          extra: { email: m.email, sourceMemberId: m.sourceMemberId },
        });
      }
    } else {
      authId = data.user?.id ?? null;
    }
    if (authId) {
      result.set(m.sourceMemberId, authId);
      toRecord.push({ sourceTable: AUTH_USER_MAP_KEY, sourceUuid: m.sourceMemberId, targetId: authId });
    }
  }

  if (toRecord.length > 0) await dbAdmin.transaction((tx) => recordIdMap(tx, orgId, toRecord));
  return result;
}

/**
 * Read every row of a source table via PostgREST, paginating with the `Range` header until the
 * server reports no more rows. Uses the shared SSRF-safe transport ({@link migrationSourceFetch}).
 */
async function readSourceRows(
  baseUrl: string,
  serviceRoleKey: string,
  sourceTable: string,
  signal?: AbortSignal,
): Promise<SourceRow[]> {
  const rows: SourceRow[] = [];
  const tablePath = `${encodeURIComponent(sourceTable)}?select=*`;
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES) {
      throw new Error(`Reading "${sourceTable}" exceeded ${MAX_PAGES} pages — aborting a likely pagination loop.`);
    }
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    const result = await migrationSourceFetch(baseUrl, serviceRoleKey, tablePath, {
      headers: { "range-unit": "items", range: `${from}-${to}`, prefer: "count=exact" },
      signal,
    });
    if (!result.ok) {
      if (result.reason === "redirected") {
        throw new Error(`The source redirected the read for "${sourceTable}"; a direct Supabase URL is required.`);
      }
      if (result.reason === "unauthorized") {
        throw new Error(`The service role key was rejected reading "${sourceTable}".`);
      }
      throw new Error(`Could not reach the source while reading "${sourceTable}".`);
    }
    const { response } = result;
    if (!response.ok && response.status !== 206) {
      throw new Error(`The source returned ${response.status} reading "${sourceTable}".`);
    }

    let batch: unknown;
    try {
      batch = await response.json();
    } catch {
      throw new Error(`The source returned an unreadable body for "${sourceTable}".`);
    }
    if (!Array.isArray(batch)) {
      throw new Error(`The source returned a non-array body for "${sourceTable}".`);
    }
    rows.push(...(batch as SourceRow[]));

    const total = parseContentRangeCount(response.headers.get("content-range"));
    // Stop on a short page (the last one) or once we've read everything the count promised.
    if (batch.length < PAGE_SIZE) break;
    if (total !== null && rows.length >= total) break;
  }
  return rows;
}

/**
 * Tables where a conflict must fail the table instead of being ignored: an existing
 * `givebutter_tier_mappings` row for the target base_dues tier was configured in PlayaOS and may point
 * at a different campaign/item — silently keeping either side would take payments against the wrong
 * Givebutter item. The operator reconciles it, then re-runs the table.
 */
const STRICT_CONFLICT_TABLES: ReadonlySet<TargetTableName> = new Set(["givebutter_tier_mappings"]);

/**
 * Target tables keyed on something other than `id` (schema property name). The runner records these
 * rows' id-map entries against the same key (see `recordedTargetId` in the runner).
 */
const KEY_COLUMNS: Partial<Record<TargetTableName, string>> = { profile_calendar_feed_tokens: "profileId" };

/** Postgres unique_violation, possibly wrapped by Drizzle's query error. */
function isUniqueViolation(err: unknown): boolean {
  const code = (e: unknown) => (e && typeof e === "object" && "code" in e ? (e as { code: unknown }).code : undefined);
  return code(err) === "23505" || code((err as { cause?: unknown } | null)?.cause) === "23505";
}

/**
 * Lock the org, then every event the rows are checked against in one statement ordered by id (the lock order of
 * givebutter-widgets-admin.ts and context/knowledge/patterns/event-row-lock-order.md), held to
 * commit. Returns the events that are archived now, whose rows must not be written (ADR-132).
 */
async function lockRowEvents(tx: Tx, orgId: string, rowEventIds: readonly unknown[]): Promise<string[]> {
  await lockOrgKeyShare(tx, orgId);
  const eventIds = [...new Set(rowEventIds.filter((id): id is string => typeof id === "string"))];
  try {
    await assertEventsWritable(tx, orgId, eventIds);
    return [];
  } catch (err) {
    // The select already ran and its locks are held; only the archived ids are needed.
    if (!(err instanceof EventReadOnlyError)) throw err;
    const archived = err.extra?.eventIds;
    return Array.isArray(archived) ? archived.map(String) : [];
  }
}

/**
 * Insert target rows with conflict-ignore on the PK, chunked, inside one transaction. `prepare` runs
 * first in that transaction and returns the rows to insert (a writer that must lock and recheck).
 * The id-map entries of the rows actually inserted are recorded in the same transaction
 * (playa-0i3qp.11.115): a run killed after the insert leaves no unmapped row for the next run to
 * write again under a fresh id.
 */
async function writeTargetRows(
  orgId: string,
  targetTable: TargetTableName,
  rows: TargetRow[],
  idMap: IdMapWrite,
  prepare?: (tx: Tx) => Promise<TargetRow[]>,
): Promise<string[]> {
  if (["containers", "packing_item_placements", "personal_items", "packing_item_status"].includes(targetTable))
    throw new Error("Global packing requires the ownership-validated atomic row/id-map writer");
  // Only writeYearEventRows passes `prepare` (the org lock and event recheck); every other caller is
  // unchecked, so a table whose event the importer owns never goes through it.
  if (ownsEventColumn(targetTable) && !prepare) throw new Error(`${targetTable} requires the event-checked writer`);
  // The annual table is written only by the participation writer, from event participation.
  if (targetTable === "member_camp_years") throw new Error("Camp year rows require the event participation writer");
  if (rows.length === 0) return [];
  const table = TARGET_TABLES[targetTable];
  const strict = STRICT_CONFLICT_TABLES.has(targetTable);
  const insertedIds: string[] = [];
  await dbAdmin
    .transaction(async (tx) => {
      // Defer deferrable FK checks to COMMIT. The self-referential `profiles.referred_by_user_id` (made
      // DEFERRABLE by the PLA-1307 migration) crosses the 500-row chunk boundary: chunk 0 can hold a row
      // whose referrer is in chunk 1, which an immediate, per-statement check rejects and rolls the whole
      // table back. Deferring lets it resolve once every profile row is present. Non-deferrable
      // constraints (every other FK here) still check immediately, so enforcement is unchanged.
      await tx.execute(sql`set constraints all deferred`);
      const toWrite = prepare ? await prepare(tx) : rows;
      for (let i = 0; i < toWrite.length; i += WRITE_CHUNK) {
        insertedIds.push(
          ...(await insertChunk(tx, table, toWrite.slice(i, i + WRITE_CHUNK), strict, KEY_COLUMNS[targetTable])),
        );
      }
      await recordIdMap(tx, orgId, insertedEntries(idMap, insertedIds));
    })
    .catch((err: unknown) => {
      if (strict && isUniqueViolation(err))
        throw new Error(
          `"${targetTable}" already has a row for this target; reconcile the existing PlayaOS configuration, then re-run this table.`,
        );
      throw err;
    });
  return insertedIds;
}

/**
 * Insert one chunk and return the `id`s of the rows actually written. Rows are built dynamically from
 * the operator's mapping plan, so they can't be statically typed against each target table — the
 * single cast here is the only place that dynamism crosses into Drizzle. `onConflictDoNothing`
 * returns only the inserted rows; projecting just `id` keeps the result small (no full rows over the
 * wire) while letting the runner record an id-map entry for exactly the rows it wrote.
 */
async function insertChunk(
  tx: Tx,
  table: PgTable,
  chunk: TargetRow[],
  strict = false,
  keyColumn = "id",
): Promise<string[]> {
  // The plan addresses columns by DB (snake_case) name; Drizzle `.values()` keys off the schema
  // property (camelCase) name, so remap or the columns silently drop (see toDrizzleRow / PLA-835).
  const rows = chunk.map((r) => toDrizzleRow(table, r));
  const insert = tx.insert(table).values(rows as unknown as (typeof table.$inferInsert)[]);
  const key = getTableColumns(table)[keyColumn];
  if (!key) throw new Error(`Target table has no "${keyColumn}" key column`);
  const inserted = await (strict ? insert : insert.onConflictDoNothing()).returning({ id: key });
  return inserted.map((r) => String(r.id));
}
