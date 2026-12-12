/**
 * The concrete {@link RunnerPorts} for the migration execute step (PLA-838 / 207c): the real source
 * PostgREST reader, the Drizzle dynamic writer (conflict-ignore), and the PLA-836 id-map wiring the
 * unit-testable runner core (PLA-837) is parameterized over. Server-only — it holds the source
 * service-role key and writes with the RLS-bypassing `dbAdmin` client.
 */

import "server-only";

import {
  accountDeletions,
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
  discountCodeEvents,
  discountCodes,
  discountsApplied,
  dismissedDuplicates,
  documentSignatures,
  documents,
  duesPayments,
  emailBroadcastRecipients,
  emailBroadcasts,
  emailLogs,
  eventParticipations,
  events,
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
  migrationIdMap,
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
import { eventIdsInLockOrder } from "@playa-os/portal-data/org/event-lock-order";
import { assertEventsWritable } from "@playa-os/portal-data/org/event-writable";
import { lockOrgKeyShare, lockOrgYearOwnership } from "@playa-os/portal-data/participation/org-lock";
import { campYearEvent } from "@playa-os/portal-data/settings/camp-year-event";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { buildSupabaseUserMetadata, isDuplicateSupabaseUserError } from "@playa-os/portal-infra/supabase/admin";
import { createServiceClient } from "@playa-os/portal-infra/supabase/server";
import { and, eq, getTableColumns, inArray, isNull, or, sql } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";

import {
  CAMP_YEAR_INTENT_KEY,
  provisionCampYearsForImport,
  resolveCampYearsForImport,
  writeImportedCampYearRows,
} from "./migration-camp-years";
import { canonicalTargetRow, toDrizzleRow } from "./migration-column-remap";
import { loadLookup as loadIdMap, recordMappings as recordIdMap } from "./migration-id-map";
import { type IdMapWrite, insertedEntries } from "./migration-id-map-write";
import { bindKey } from "./migration-key-binding-write";
import { KEY_TABLE_KEY, knownKeyTable, tableBindingId } from "./migration-key-bindings";
import type { TargetTableName } from "./migration-mapping-types";
import { INHERITED_EVENT_TABLES, inheritedEvents, YEAR_EVENT_MEMBER_RULES } from "./migration-participation";
import { claimImportOrigin, recordImportProvenance } from "./migration-provenance";
import {
  type OrphanMember,
  type ParentKeys,
  PENDING_DELETION_MEMBER,
  type RunnerPorts,
  type SourceRow,
  type TargetRow,
} from "./migration-runner";
import type { MigrationSessionPayload } from "./migration-session";
import { normalizeSourceUrl } from "./migration-source";
import { readSourceRows as readPagedSourceRows, sourceKeysFromSpec } from "./migration-source-read";
import { paymentReferenceColumns, profileReferenceColumns } from "./migration-target-schema";
import { changedYears, ownsEventColumn, windowEventOf } from "./migration-year-event";
import { getSupabaseUrl } from "./supabase-env";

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

/** Target rows are inserted in chunks this big. */
const WRITE_CHUNK = 500;

/** The import lease's write fence (`fenceRun`): runs first in every write transaction of a run. */
export type Fence = (tx: Tx) => Promise<void>;

/** A write transaction of a run: the fence first, so a run that lost its lease writes nothing. */
function fencedTransaction<T>(fence: Fence | undefined, work: (tx: Tx) => Promise<T>): Promise<T> {
  return dbAdmin.transaction(async (tx) => {
    await fence?.(tx);
    return work(tx);
  });
}

/** True unless the source is exactly this deployment's own Supabase project (fail closed on any doubt). */
function isForeignSource(sourceBaseUrl: string): boolean {
  try {
    return sourceBaseUrl !== normalizeSourceUrl(getSupabaseUrl());
  } catch {
    return true;
  }
}

/**
 * The source reader for `session`: every row of a table, or a refusal (`migration-source-read.ts`).
 * `verify` adds the keys-only second pass that finalize and its listing need to certify a year.
 */
export function createSourceReader(
  session: MigrationSessionPayload,
  options: { signal?: AbortSignal; verify?: boolean } = {},
): (table: string) => Promise<SourceRow[]> {
  const baseUrl = normalizeSourceUrl(session.projectUrl);
  if (!baseUrl) throw new Error("The migration source URL is not a valid Supabase project URL.");
  const { serviceRoleKey } = session;
  const { signal, verify } = options;
  const source = { baseUrl, serviceRoleKey, keys: sourceKeysFromSpec(baseUrl, serviceRoleKey, signal), signal };
  return (table) => readPagedSourceRows(source, table, { verify });
}

/**
 * Build the real {@link RunnerPorts}: source PostgREST read + Drizzle write + PLA-836 id-map. The
 * `session` is the opened (decrypted) migration session — its `projectUrl` is re-validated here so a
 * tampered handle can't redirect the read. `signal` (the request's) aborts in-flight source reads when
 * the client disconnects, complementing the runner's between-table abort check.
 */
export function createRunnerPorts(session: MigrationSessionPayload, signal?: AbortSignal, fence?: Fence): RunnerPorts {
  const baseUrl = normalizeSourceUrl(session.projectUrl);
  if (!baseUrl) throw new Error("The migration source URL is not a valid Supabase project URL.");
  const { orgId } = session;
  const write = <T>(work: (tx: Tx) => Promise<T>) => fencedTransaction(fence, work);
  const readSourceRows = createSourceReader(session, { signal });

  return {
    sourceAuthIdsForeign: isForeignSource(baseUrl),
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
      await write((tx) => validatePackingOwner(tx, orgId, supabaseUserId, containerId));
    },
    writeMappedRows: async (target, rows, mapKey, entries) => {
      if (!isPackingTarget(target)) throw new Error("Atomic global writer only supports packing targets");
      return write(async (tx) => {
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
        if (entries.length > 0) await bindKey(tx, orgId, mapKey, target);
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
    loadParticipations: async (eventIds, profileIds) => {
      const found = await dbAdmin
        .select({ eventId: eventParticipations.eventId, profileId: eventParticipations.profileId })
        .from(eventParticipations)
        .where(
          and(
            eq(eventParticipations.orgId, orgId),
            inArray(eventParticipations.eventId, [...eventIds]),
            inArray(eventParticipations.profileId, [...profileIds]),
          ),
        );
      return new Set(found.map((row) => `${row.eventId}:${row.profileId}`));
    },
    loadArchivedEvents: async (eventIds) => {
      const found = await dbAdmin
        .select({ id: events.id })
        .from(events)
        .where(and(eq(events.orgId, orgId), inArray(events.id, [...eventIds]), eq(events.status, "archived")));
      return new Set(found.map((row) => row.id));
    },
    loadParentEvents: async (table, ids) => {
      const parent = EVENT_SOURCE_TABLES[table];
      const found = await dbAdmin
        .select({ id: parent.id, eventId: parent.eventId })
        .from(parent)
        .where(and(eq(parent.orgId, orgId), inArray(parent.id, [...ids])));
      return new Map(found.map((row) => [row.id, row.eventId]));
    },
    provisionCampYears: () => provisionCampYearsForImport(orgId, readSourceRows, fence),
    resolveCampYears: () => resolveCampYearsForImport(orgId),
    checkImportOrigin: () => write((tx) => claimImportOrigin(tx, orgId, baseUrl)),
    recordImportProvenance: (plan) =>
      write(async (tx) => {
        const intents = await loadIdMap(tx, orgId, CAMP_YEAR_INTENT_KEY);
        const yearEvents = new Map([...intents].map(([key, eventId]) => [Number(key.split(":")[0]), eventId]));
        await recordImportProvenance(tx, orgId, { origin: baseUrl, plan, yearEvents });
      }),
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
      await write(async (tx) => {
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
    readSource: readSourceRows,
    writeRows: (targetTable, rows, idMap) => writeTargetRows(fence, orgId, targetTable, rows, idMap),
    writeCampYearRows: (rows, mapKey) => writeImportedCampYearRows(orgId, rows, mapKey, readSourceRows, fence),
    writeYearEventRows: async (table, rows, idMap, guards, years, annualFrom, parentKeys) => {
      // The rows as inserted, so every id checked below is the id written.
      const target = table === "member_camp_years" ? null : TARGET_TABLES[table];
      const canonical = target ? rows.map((row) => canonicalTargetRow(target, row)) : rows;
      let checked: unknown[][] = canonical.map((row, i) => [...(guards?.[i] ?? [row.event_id])]);
      let rowEvents: (string | null)[] | undefined;
      let inheritedChecks: string[][] | undefined;
      let archivedEventIds: string[] = [];
      let undatedEventIds: string[] = [];
      let changed: number[] = [];
      let linked: LinkedPairs = { created: [], rows: [] };
      let missingParents: (string | null)[] = [];
      let arrived: boolean[] = [];
      const insertedIds = await writeTargetRows(
        fence,
        orgId,
        table,
        canonical,
        idMap,
        async (tx) => {
          // Lock order (context/knowledge/patterns/event-row-lock-order.md), each step held to commit:
          //   1. org NO KEY UPDATE (year ownership), so the years re-read here stay as read;
          //   2. every payment the rows reference, FOR KEY SHARE in id order: a refund holds its payment
          //      FOR UPDATE, then reaches its rentals' events through the window trigger, so a payment
          //      key share taken after the event would close that cycle;
          //   3. every profile the rows reference, with each signature's participation member, FOR KEY
          //      SHARE in id order: the insert's foreign keys take these, and taken after the event they
          //      invert registration's profile → event order;
          //   4. group C parents FOR SHARE in id order (a signature's document, then its application);
          //   5. org KEY SHARE (a re-lock), then the events checked in one statement by id: FOR SHARE, or
          //      FOR UPDATE for bike_rentals, whose window trigger then re-takes FOR UPDATE (no upgrade);
          //   6. signature participations FOR SHARE in id order, confirmed against the unlocked read;
          //   7. for bike_rentals, the bikes the window trigger bumps, FOR NO KEY UPDATE in id order: the
          //      trigger otherwise takes them row by row in source order, against the id order
          //      `revalidate_event_bike_rentals` takes them in while it holds another event;
          //   8. the other parents the insert's keys check (`REFERENCED_PARENTS`), FOR KEY SHARE in id
          //      order: the mode and place the keys take them in, so this only fixes their order;
          //   9. no lock: a money row prepared annual for a missing participation re-reads it
          //      (`arrivedParticipations`). A participation insert conflicts with no lock held here, so
          //      one committed after this read still leaves the row annual: the window is narrowed to
          //      this transaction, not closed (full fix: playa-0i3qp.11.130).
          await lockOrgYearOwnership(tx, orgId);
          changed = await changedYears(years ?? [], (year) => campYearEvent(tx, orgId, year));
          // Read without a lock to learn each signature's event and signer; locked and confirmed in step 6.
          const participations =
            table === "document_signatures"
              ? await readParticipations(tx, orgId, idsOf(canonical, "participation_id"))
              : new Map<string, ParticipationOwner>();
          const paymentColumns = paymentReferenceColumns(table);
          const payments = await lockReferencedPayments(
            tx,
            orgId,
            paymentColumns.flatMap((column) => idsOf(canonical, column)),
          );
          const profileColumns = profileReferenceColumns(table);
          const members = await lockReferencedProfiles(tx, orgId, [
            ...profileColumns.flatMap((column) => idsOf(canonical, column)),
            ...[...participations.values()].flatMap((owner) => (owner.profileId ? [owner.profileId] : [])),
          ]);
          // A row naming a member or payment outside the org, or whose guarded subject has an account
          // deletion on record (`guard_deleting_account`, `deletionSubjects`), is left out
          // (`parent_missing`): its insert would fail and roll back the whole table.
          const deleting = await profilesPendingDeletion(tx, members);
          missingParents = canonical.map(
            (row) =>
              missingReference(row, profileColumns, members, "member") ??
              (deletionSubjects(table, row, participations).some((id) => deleting.has(id))
                ? PENDING_DELETION_MEMBER
                : null) ??
              missingReference(row, paymentColumns, payments, "payment"),
          );
          // A group C child is inserted with event_id NULL and its trigger copies the parent's event, so
          // the event checked is the parent's, read here under the parent's lock (ADR-132).
          if (INHERITED_EVENT_TABLES[table]) {
            const inherited = await lockInheritedEvents(tx, orgId, table, canonical, participations);
            rowEvents = inherited.events;
            missingParents = missingParents.map((noun, i) => noun ?? inherited.missing[i] ?? null);
            // Every event the row is checked against (`inheritedEvents`): the trigger's, and a
            // signature's owner's, which must match it.
            checked = inherited.checked;
            inheritedChecks = inherited.checked;
          }
          archivedEventIds = await lockRowEvents(tx, orgId, checked.flat(), eventLockMode(table));
          await lockSignatureParticipations(tx, orgId, participations);
          // Read under the event locks just taken, so the dates checked are the dates the guard reads.
          const windowEvents = canonical.map((row) => windowEventOf(table, row));
          await lockWindowBikes(
            tx,
            orgId,
            canonical.filter((_row, i) => windowEvents[i] !== null),
          );
          undatedEventIds = await undatedEvents(tx, orgId, windowEvents);
          // A row naming a parent the org lacks is left out (`parent_missing`), as above.
          const referenced = await lockReferencedParents(tx, orgId, table, canonical, rowEvents, parentKeys);
          missingParents = missingParents.map((noun, i) => noun ?? referenced[i] ?? null);
          arrived = await arrivedParticipations(tx, orgId, table, canonical, annualFrom);
          const writable = canonical.filter((_row, i) => {
            if (missingParents[i]) return false;
            if (arrived[i]) return false;
            const year = years?.[i]?.year;
            if (year !== undefined && changed.includes(year)) return false;
            const windowEvent = windowEvents[i];
            if (windowEvent && undatedEventIds.includes(windowEvent)) return false;
            return !checked[i]?.some((id) => archivedEventIds.includes(String(id)));
          });
          if (table === "scholarships") linked = await linkScholarshipCodeEvents(tx, orgId, writable);
          return writable;
        },
        table === "scholarships" ? (tx, ids) => unlinkUnusedCodeEvents(tx, orgId, linked, ids) : undefined,
      );
      return {
        insertedIds,
        archivedEventIds,
        changedYears: changed,
        ...(rowEvents ? { rowEvents } : {}),
        ...(inheritedChecks ? { inheritedChecks } : {}),
        ...(undatedEventIds.length > 0 ? { undatedEventIds } : {}),
        ...(missingParents.some(Boolean) ? { missingParents } : {}),
        ...(arrived.some(Boolean) ? { participationArrived: arrived } : {}),
      };
    },
    loadLookup: (mapKey) => dbAdmin.transaction((tx) => loadIdMap(tx, orgId, mapKey)),
    provisionAuthUsers: (members) => provisionAuthUsers(orgId, members, fence),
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
export const AUTH_USER_MAP_KEY = "authuser:members";

/** Best-effort first/last split of a display name for Supabase user metadata. */
function splitName(name: string | null): { firstName: string; lastName: string } {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

/** An existing auth user and the org (if any) whose import created it (`app_metadata`, service-role only). */
interface ResolvedAuthUser {
  id: string;
  importOrgId: string | null;
}

/** `app_metadata` key stamped on every user an import creates, so only that org's re-run may relink it. */
const IMPORT_ORG_METADATA_KEY = "migration_import_org_id";

/** A lazily-paginated email→authId cache, shared across the member loop so duplicates don't re-scan. */
interface UserEmailCache {
  byEmail: Map<string, ResolvedAuthUser>;
  nextPage: number;
  exhausted: boolean;
}

/**
 * Resolve an existing auth user by email (the duplicate-email link), paginating `admin.listUsers`
 * lazily into a shared cache so a run with many duplicates doesn't re-scan every user each time.
 * Throws on a listUsers API error — swallowing it would silently drop a member the system knows exists.
 */
async function findAuthUserIdByEmail(
  supabase: ReturnType<typeof createServiceClient>,
  email: string,
  cache: UserEmailCache,
): Promise<ResolvedAuthUser | null> {
  const target = email.toLowerCase();
  if (cache.byEmail.has(target)) return cache.byEmail.get(target) ?? null;
  const perPage = 1000;
  while (!cache.exhausted) {
    const { data, error } = await supabase.auth.admin.listUsers({ page: cache.nextPage, perPage });
    if (error) throw error;
    cache.nextPage++;
    for (const u of data.users) {
      if (!u.email || !u.id) continue;
      const stamp = u.app_metadata?.[IMPORT_ORG_METADATA_KEY];
      cache.byEmail.set(u.email.toLowerCase(), { id: u.id, importOrgId: typeof stamp === "string" ? stamp : null });
    }
    if (cache.byEmail.has(target)) return cache.byEmail.get(target) ?? null;
    if (data.users.length < perPage) cache.exhausted = true;
  }
  return null;
}

/**
 * Provision (or resolve an existing) Supabase auth user for each orphan member in the TARGET project,
 * recording `sourceMemberId → authId` under {@link AUTH_USER_MAP_KEY} so re-runs reuse the ids and
 * never create duplicate `auth.users` rows (PLA-835). A member whose email already has an auth user
 * links to it ONLY when this same org's earlier import created that user (crash recovery); any other
 * existing account belongs to someone who never consented to this org, so the member is left out of
 * the map (and logged) like one that can't be created, and the runner skips its profile (PLAT-01).
 * Uses `createServiceClient()` (the TARGET project's service role), NOT the source session key.
 */
async function provisionAuthUsers(orgId: string, members: OrphanMember[], fence?: Fence): Promise<Map<string, string>> {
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
      app_metadata: { [IMPORT_ORG_METADATA_KEY]: orgId },
      // Preserve the source auth id when the caller supplied one (`auth_provisioned`), so
      // `profiles.id = supabase_user_id = target auth id` for a fresh-target cutover. Omitted for
      // orphans, which let GoTrue generate an id.
      ...(m.desiredId ? { id: m.desiredId } : {}),
    });
    if (error) {
      if (isDuplicateSupabaseUserError(error)) {
        const existingUser = await findAuthUserIdByEmail(supabase, m.email, userCache);
        authId = existingUser?.importOrgId === orgId ? existingUser.id : null;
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

  if (toRecord.length > 0) await fencedTransaction(fence, (tx) => recordIdMap(tx, orgId, toRecord));
  return result;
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

/** Parents a group C trigger copies `event_id` from (`migration-participation`). */
const PARENT_TABLES = { documents, meetings, shelters, shifts } as const;

/** Every table a group C row's event can come from (`inheritedEventSources`), for the unlocked reads. */
const EVENT_SOURCE_TABLES = { ...PARENT_TABLES, applications, event_participations: eventParticipations } as const;

/** Parent rows of `table` in the org, FOR SHARE in id order, with their events by id. */
async function lockParents(
  tx: Tx,
  orgId: string,
  table: keyof typeof PARENT_TABLES | "applications",
  ids: readonly string[],
): Promise<Map<string, string | null>> {
  if (ids.length === 0) return new Map();
  const parent = table === "applications" ? applications : PARENT_TABLES[table];
  const found = await tx
    .select({ id: parent.id, eventId: parent.eventId })
    .from(parent)
    .where(and(eq(parent.orgId, orgId), inArray(parent.id, [...new Set(ids)])))
    .orderBy(parent.id)
    .for("share");
  return new Map(found.map((row) => [row.id, row.eventId]));
}

function idsOf(rows: readonly TargetRow[], column: string): string[] {
  return rows.flatMap((row) => (typeof row[column] === "string" && row[column] !== "" ? [row[column]] : []));
}

/** A participation as a signature's trigger reads it: the event and the signer it gives. */
interface ParticipationOwner {
  eventId: string | null;
  profileId: string | null;
}

/**
 * The bikes of the rentals the window trigger checks, FOR NO KEY UPDATE in id order, after their
 * events: the trigger's own `reservation_version` bump then re-takes a held lock, and bikes are always
 * taken in the order `revalidate_event_bike_rentals` takes them (context/knowledge/patterns/event-row-lock-order.md).
 */
async function lockWindowBikes(tx: Tx, orgId: string, rows: readonly TargetRow[]): Promise<void> {
  const unique = eventIdsInLockOrder(rows.flatMap((row) => (typeof row.bike_id === "string" ? [row.bike_id] : [])));
  if (unique.length === 0) return;
  await tx
    .select({ id: bikeInventory.id })
    .from(bikeInventory)
    .where(and(eq(bikeInventory.orgId, orgId), inArray(bikeInventory.id, unique)))
    .orderBy(bikeInventory.id)
    .for("no key update");
}

/**
 * Lock the payments an insert references FOR KEY SHARE, in id order, before the profiles and events
 * (step 2): the order of a refund, which holds its payment and then reaches events (event-row-lock-order.md).
 */
async function lockReferencedPayments(tx: Tx, orgId: string, ids: readonly string[]): Promise<ReadonlySet<string>> {
  const unique = eventIdsInLockOrder(ids);
  if (unique.length === 0) return new Set();
  const found = await tx
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.orgId, orgId), inArray(payments.id, unique)))
    .orderBy(payments.id)
    .for("key share");
  return new Set(found.map((row) => row.id.toLowerCase()));
}

/**
 * Lock the profiles an insert references FOR KEY SHARE, in id order in one statement, before any parent
 * or event (step 3 of the writer's order). The foreign keys take the same mode, so this only moves
 * their lock earlier. Returns the profiles found; one outside the org is left unlocked, and its row
 * is left out (`parent_missing`).
 */
async function lockReferencedProfiles(tx: Tx, orgId: string, ids: readonly string[]): Promise<ReadonlySet<string>> {
  // Lowercased and sorted as uuids are (the helper is not event-specific).
  const unique = eventIdsInLockOrder(ids);
  if (unique.length === 0) return new Set();
  const found = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, unique)))
    .orderBy(profiles.id)
    .for("key share");
  return new Set(found.map((row) => row.id.toLowerCase()));
}

/**
 * The subject column each written table's `guard_deleting_account` trigger checks, as the live
 * triggers name it (`supabase/migrations/20261008190000_global_account_deletion_guard.sql:66-90`
 * derives them from the single-column foreign keys to profiles). Attribution columns (`assigned_by`,
 * `checked_out_by`, `signed_up_by_user_id`, …) are not guarded. A real-Postgres test checks this map
 * against `pg_trigger`.
 */
export const DELETION_GUARDED_COLUMNS: Readonly<Partial<Record<TargetTableName, readonly string[]>>> = {
  bike_rentals: ["member_id"],
  document_signatures: ["user_id"],
  fee_assignments: ["user_id"],
  meeting_rsvps: ["user_id"],
  sap_assignments: ["user_id"],
  scholarships: ["user_id"],
  shelter_assignments: ["user_id"],
  shift_signups: ["user_id"],
};

/**
 * The profiles (lowercased) the deletion guard checks for `row`: its guarded columns, and for a
 * signature with no `user_id`, the participation's member, which the signature trigger fills in.
 */
function deletionSubjects(
  table: TargetTableName,
  row: TargetRow,
  participations: ReadonlyMap<string, ParticipationOwner>,
): string[] {
  const subjects = (DELETION_GUARDED_COLUMNS[table] ?? []).flatMap((column) => {
    const id = row[column];
    return typeof id === "string" && id !== "" ? [id.toLowerCase()] : [];
  });
  if (table === "document_signatures" && subjects.length === 0 && typeof row.participation_id === "string") {
    const signer = participations.get(row.participation_id)?.profileId;
    if (signer) subjects.push(signer.toLowerCase());
  }
  return subjects;
}

/**
 * The locked profiles (lowercased ids) with an account deletion on record, which
 * `guard_deleting_account` refuses a new row for: one named in a deletion's `profile_ids`, or whose
 * Supabase user has a deletion. Read after the profiles are locked, so a deletion that starts later
 * waits on those locks.
 */
async function profilesPendingDeletion(tx: Tx, ids: ReadonlySet<string>): Promise<ReadonlySet<string>> {
  if (ids.size === 0) return new Set();
  const rows = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      and(
        inArray(profiles.id, [...ids]),
        sql`EXISTS (SELECT 1 FROM ${accountDeletions} d
          WHERE d.supabase_user_id = ${profiles.supabaseUserId} OR ${profiles.id} = ANY (d.profile_ids))`,
      ),
    );
  return new Set(rows.map((row) => row.id.toLowerCase()));
}

/** `noun` when one of the row's `columns` names an id not in `found`, else null. */
function missingReference(
  row: TargetRow,
  columns: readonly string[],
  found: ReadonlySet<string>,
  noun: string,
): string | null {
  const absent = columns.some((column) => {
    const id = row[column];
    return typeof id === "string" && id !== "" && !found.has(id.toLowerCase());
  });
  return absent ? noun : null;
}

/**
 * The event each group C child's trigger will copy, per row, with the parents locked FOR SHARE to
 * commit so that event cannot change before the insert. The caller holds the org and the referenced
 * profiles; the parents come before the event, as in the shelter writers. A signature takes its
 * document's event, else its application's, else its participation's, as
 * `sync_document_signature_event_id` does, and locks the document then the application as it does.
 * Its participation comes from the caller's unlocked read and is locked after the event
 * (`lockSignatureParticipations`). `missing` names, per row, a parent (or a signature's application)
 * the row names that is not in the org, else null: that row is left out (`parent_missing`), since its
 * key would fail the insert and roll back the whole table.
 */
async function lockInheritedEvents(
  tx: Tx,
  orgId: string,
  table: TargetTableName,
  rows: readonly TargetRow[],
  participations: ReadonlyMap<string, ParticipationOwner>,
): Promise<{ events: (string | null)[]; checked: string[][]; missing: (string | null)[] }> {
  const rule = INHERITED_EVENT_TABLES[table];
  if (!rule) return { events: rows.map(() => null), checked: rows.map(() => []), missing: rows.map(() => null) };
  const parents = await lockParents(tx, orgId, rule.parentTable, idsOf(rows, rule.parentColumn));
  const eventOf = (map: ReadonlyMap<string, string | null>, id: unknown) =>
    typeof id === "string" ? (map.get(id) ?? null) : null;
  const absent = (map: ReadonlyMap<string, string | null>, id: unknown) =>
    typeof id === "string" && id !== "" && !map.has(id);
  const parentNoun = rule.parentTable.replace(/s$/, "");
  if (table !== "document_signatures") {
    const resolved = rows.map((row) => inheritedEvents([eventOf(parents, row[rule.parentColumn])]));
    return {
      events: resolved.map((r) => r.event),
      checked: resolved.map((r) => r.checked),
      missing: rows.map((row) => (absent(parents, row[rule.parentColumn]) ? parentNoun : null)),
    };
  }
  const owners = await lockParents(tx, orgId, "applications", idsOf(rows, "application_id"));
  // In `inheritedEventSources` order: the document's, the application's, the participation's.
  const resolved = rows.map((row) =>
    inheritedEvents([
      eventOf(parents, row[rule.parentColumn]),
      eventOf(owners, row.application_id),
      typeof row.participation_id === "string" ? (participations.get(row.participation_id)?.eventId ?? null) : null,
    ]),
  );
  return {
    events: resolved.map((r) => r.event),
    checked: resolved.map((r) => r.checked),
    missing: rows.map((row) => {
      if (absent(parents, row[rule.parentColumn])) return parentNoun;
      if (absent(owners, row.application_id)) return "application";
      return signatureOwnerMismatch(row, eventOf(parents, row[rule.parentColumn]), owners, participations);
    }),
  };
}

/**
 * What `sync_document_signature_event_id` would refuse in a signature whose parents are all in the
 * org, else null: a participation the org does not have (absent from the read), a signer other than
 * the participation's member, or a document whose event is not its owner's event. Each would fail
 * the insert and roll back the whole table.
 */
function signatureOwnerMismatch(
  row: TargetRow,
  documentEvent: string | null,
  applications: ReadonlyMap<string, string | null>,
  participations: ReadonlyMap<string, ParticipationOwner>,
): string | null {
  const participationId = row.participation_id;
  const participation = typeof participationId === "string" ? participations.get(participationId) : undefined;
  if (typeof participationId === "string" && participationId !== "") {
    if (!participation) return "participation";
    if (typeof row.user_id === "string" && row.user_id.toLowerCase() !== participation.profileId?.toLowerCase())
      return "participation for its signer";
  }
  const applicationEvent =
    typeof row.application_id === "string" ? (applications.get(row.application_id) ?? null) : null;
  const ownerEvent = applicationEvent ?? participation?.eventId ?? null;
  return documentEvent !== null && ownerEvent !== null && documentEvent !== ownerEvent
    ? "document for its owner's event"
    : null;
}

async function readParticipations(
  tx: Tx,
  orgId: string,
  ids: readonly string[],
  lock?: "share",
): Promise<Map<string, ParticipationOwner>> {
  if (ids.length === 0) return new Map();
  const query = tx
    .select({
      id: eventParticipations.id,
      eventId: eventParticipations.eventId,
      profileId: eventParticipations.profileId,
    })
    .from(eventParticipations)
    .where(and(eq(eventParticipations.orgId, orgId), inArray(eventParticipations.id, [...new Set(ids)])));
  const found = lock ? await query.orderBy(eventParticipations.id).for(lock) : await query;
  return new Map(found.map((row) => [row.id, { eventId: row.eventId, profileId: row.profileId }]));
}

/**
 * Lock every signature's participation FOR SHARE, in id order, as `sync_document_signature_event_id`
 * reads it, so the archive check and the insert see one row version. After the events: a participation
 * lock taken before its event inverts the lock order (event SHARE before participation) against a
 * registration or promote holding the event FOR UPDATE. The event and signer were chosen from an
 * unlocked read, so a participation whose event or member differs now refuses the table, to be re-run.
 */
async function lockSignatureParticipations(
  tx: Tx,
  orgId: string,
  read: ReadonlyMap<string, ParticipationOwner>,
): Promise<void> {
  if (read.size === 0) return;
  const locked = await readParticipations(tx, orgId, [...read.keys()], "share");
  for (const [id, owner] of read) {
    const now = locked.get(id);
    if (now?.eventId !== owner.eventId || now?.profileId !== owner.profileId)
      throw new Error("A signature's participation changed during the import; re-run document_signatures.");
  }
}

/**
 * Per row, whether the participation a money row was prepared annual for (`annualFrom`: its event)
 * now exists for every member its rule checks (22, #2512 F1). Prepare read participations outside
 * this transaction; one created since would leave the row annual and mapped for good, out of its
 * event's finance views, so the writer withholds it and a re-run writes it with its event. Read
 * without a lock, after every lock the writer takes: an insert of a participation conflicts with none
 * of them, so one committed after this read is still missed (playa-0i3qp.11.130).
 */
async function arrivedParticipations(
  tx: Tx,
  orgId: string,
  table: TargetTableName,
  rows: readonly TargetRow[],
  annualFrom: readonly (string | null)[] | undefined,
): Promise<boolean[]> {
  const rule = YEAR_EVENT_MEMBER_RULES[table];
  if (!annualFrom || rule?.missing !== "annual") return rows.map(() => false);
  const membersOf = (row: TargetRow) =>
    rule.memberColumns.flatMap((column) => (typeof row[column] === "string" ? [row[column] as string] : []));
  const eventIds = [...new Set(annualFrom.filter((id): id is string => id !== null))];
  const profileIds = [...new Set(rows.flatMap(membersOf))];
  if (eventIds.length === 0 || profileIds.length === 0) return rows.map(() => false);
  const found = await tx
    .select({ eventId: eventParticipations.eventId, profileId: eventParticipations.profileId })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        inArray(eventParticipations.eventId, eventIds),
        inArray(eventParticipations.profileId, profileIds),
      ),
    );
  const present = new Set(found.map((row) => `${row.eventId}:${row.profileId}`));
  return rows.map((row, i) => {
    const eventId = annualFrom[i];
    const members = membersOf(row);
    return eventId != null && members.length > 0 && members.every((id) => present.has(`${eventId}:${id}`));
  });
}

/**
 * The parents a writer's insert checks by foreign key that no earlier step reads: the column, its
 * table, the noun its warning uses, and whether the key also pins the row's event (`*_same_event_fkey`).
 * Profiles, payments, group C parents and a signature's owners are checked by their own steps.
 */
const REFERENCED_PARENTS: Readonly<
  Partial<
    Record<
      TargetTableName,
      readonly {
        column: string;
        table: PgTable;
        noun: string;
        ofMeeting?: true;
        /** The parent's target name: the row must be one an id-map key importing it names. */
        importedOnly?: TargetTableName;
      }[]
    >
  >
> = {
  bike_rentals: [
    { column: "type_id", table: bikeTypes, noun: "bike type" },
    { column: "bike_id", table: bikeInventory, noun: "bike" },
    { column: "waiver_document_id", table: documents, noun: "waiver document" },
  ],
  // `inherit_meeting_rsvp_event_id` also refuses an option of another meeting, or of another event.
  meeting_rsvps: [{ column: "date_option_id", table: meetingDateOptions, noun: "date option", ofMeeting: true }],
  // `importedOnly`: the code must also be the target of an id-map entry under a key that imports
  // discount codes (`parentKeys`, the run plan's `keysWriting("discount_codes")`), not of any entry:
  // an entry of another table, or a provenance row, proves nothing. Linking it in
  // `discount_code_events` enables it for the event's payments, so a code that merely exists in the
  // org is refused even if a plan got past `assertOwnedReferences` (#2512, Copilot overview, A1).
  // Keys are bound to one table (`assertKeyOwnership`), so an entry under such a key is a code row an
  // import wrote. An entry an older import wrote under the default key (`scholarships:discount_codes`,
  // the scholarship code synthesis) passes, whatever table it named: before the binding, only a plan
  // that chose that key for another table could have put a non-code row under it.
  scholarships: [
    { column: "discount_code_id", table: discountCodes, noun: "discount code", importedOnly: "discount_codes" },
  ],
};

/**
 * Per row, the noun of a `REFERENCED_PARENTS` parent it names that is not in the org (or, for an
 * RSVP's date option, not of the row's meeting and event, as its trigger requires), else null. Each parent table is locked FOR KEY SHARE in
 * id order, in the table order above.
 */
async function lockReferencedParents(
  tx: Tx,
  orgId: string,
  table: TargetTableName,
  rows: readonly TargetRow[],
  rowEvents: readonly (string | null)[] | undefined,
  parentKeys: ParentKeys | undefined,
): Promise<(string | null)[]> {
  const missing: (string | null)[] = rows.map(() => null);
  for (const ref of REFERENCED_PARENTS[table] ?? []) {
    const ids = eventIdsInLockOrder(idsOf(rows, ref.column));
    if (ids.length === 0) continue;
    const columns = getTableColumns(ref.table) as Record<string, AnyPgColumn>;
    const id = columns.id as AnyPgColumn;
    const found = await tx
      .select({ id, eventId: columns.eventId ?? sql<null>`NULL`, meetingId: columns.meetingId ?? sql<null>`NULL` })
      .from(ref.table)
      .where(and(eq(columns.orgId as AnyPgColumn, orgId), inArray(id, ids)))
      .orderBy(id)
      .for("key share");
    const parentOf = new Map(
      found.map((row) => [
        String(row.id).toLowerCase(),
        { eventId: (row.eventId as string | null) ?? null, meetingId: (row.meetingId as string | null) ?? null },
      ]),
    );
    const imported = ref.importedOnly
      ? await importedTargets(tx, orgId, [...parentOf.keys()], parentKeys?.[ref.importedOnly] ?? [], ref.importedOnly)
      : null;
    rows.forEach((row, i) => {
      const value = row[ref.column];
      if (missing[i] || typeof value !== "string" || value === "") return;
      const parent = parentOf.get(value.toLowerCase());
      if (!parent) missing[i] = ref.noun;
      else if (imported && !imported.has(value.toLowerCase())) missing[i] = `imported ${ref.noun}`;
      else if (ref.ofMeeting && !isOptionOf(parent, row.meeting_id, rowEvents?.[i] ?? null))
        missing[i] = `${ref.noun} for its meeting`;
    });
  }
  return missing;
}

/**
 * Of `ids` (lowercased), those an id-map entry of the org under one of `keys` names as its target:
 * rows an import wrote under a key that imports their table. A key counts only when it is bound to
 * `parent`, by its binding row or as the default plan's key for it (#2512): the plan's claim alone is
 * not enough, since an earlier run could have filled the key with another table's ids. With no such
 * key, none (fail closed).
 */
async function importedTargets(
  tx: Tx,
  orgId: string,
  ids: readonly string[],
  claimed: readonly string[],
  parent: TargetTableName,
): Promise<Set<string>> {
  if (ids.length === 0 || claimed.length === 0) return new Set();
  const bindingRows = await tx
    .select({ sourceUuid: migrationIdMap.sourceUuid, targetId: migrationIdMap.targetId })
    .from(migrationIdMap)
    .where(
      and(
        eq(migrationIdMap.orgId, orgId),
        eq(migrationIdMap.sourceTable, KEY_TABLE_KEY),
        inArray(migrationIdMap.sourceUuid, [...claimed]),
      ),
    );
  const parentId = tableBindingId(parent);
  const bound = new Map(bindingRows.map((r) => [r.sourceUuid, String(r.targetId).toLowerCase()]));
  const keys = claimed.filter((key) => (bound.has(key) ? bound.get(key) === parentId : knownKeyTable(key) === parent));
  if (keys.length === 0) return new Set();
  const found = await tx
    .select({ targetId: migrationIdMap.targetId })
    .from(migrationIdMap)
    .where(
      and(
        eq(migrationIdMap.orgId, orgId),
        inArray(migrationIdMap.sourceTable, [...keys]),
        inArray(migrationIdMap.targetId, [...ids]),
      ),
    );
  return new Set(found.map((row) => String(row.targetId).toLowerCase()));
}

/** Whether a date option is the RSVP's meeting's and its event's (NULL matching NULL, as `IS DISTINCT FROM`). */
function isOptionOf(
  option: { eventId: string | null; meetingId: string | null },
  meetingId: unknown,
  eventId: string | null,
): boolean {
  const sameMeeting = typeof meetingId === "string" && option.meetingId?.toLowerCase() === meetingId.toLowerCase();
  return sameMeeting && option.eventId === eventId;
}

interface CodeEventPair {
  eventId: string;
  discountCodeId: string;
}

/** The links this transaction created, and each written scholarship's id with the pair it names. */
interface LinkedPairs {
  created: CodeEventPair[];
  rows: { id: string; pair: CodeEventPair }[];
}

/**
 * A scholarship with an event and a code names `(org, event, code)` in `discount_code_events`
 * (`scholarships_event_discount_eligibility_fkey`). Link each pair before the insert, as the
 * scholarship provider write does; an existing link is kept. An annual scholarship needs none.
 * Returns the links created here, for `unlinkUnusedCodeEvents` once the insert has run.
 */
async function linkScholarshipCodeEvents(tx: Tx, orgId: string, rows: readonly TargetRow[]): Promise<LinkedPairs> {
  const pairs = new Map<string, { orgId: string; eventId: string; discountCodeId: string }>();
  const named: LinkedPairs["rows"] = [];
  for (const row of rows) {
    // The scholarship as inserted, so the pair linked is the pair its foreign key names.
    const { id, event_id: eventId, discount_code_id: discountCodeId } = canonicalTargetRow(scholarships, row);
    if (typeof eventId !== "string" || typeof discountCodeId !== "string") continue;
    pairs.set(`${eventId}:${discountCodeId}`, { orgId, eventId, discountCodeId });
    named.push({ id: String(id), pair: { eventId, discountCodeId } });
  }
  if (pairs.size === 0) return { created: [], rows: named };
  const created = await tx
    .insert(discountCodeEvents)
    .values([...pairs.values()])
    .onConflictDoNothing()
    .returning({ eventId: discountCodeEvents.eventId, discountCodeId: discountCodeEvents.discountCodeId });
  return { created, rows: named };
}

/**
 * Eligibility only for scholarships this transaction inserted. A row that met an existing id
 * (`onConflictDoNothing`) was not written, so a link created for it alone is removed before commit.
 * Only links created here are candidates: one that already existed may back another scholarship.
 */
async function unlinkUnusedCodeEvents(
  tx: Tx,
  orgId: string,
  linked: LinkedPairs,
  insertedIds: readonly string[],
): Promise<void> {
  const inserted = new Set(insertedIds);
  const used = new Set(
    linked.rows.filter((row) => inserted.has(row.id)).map(({ pair }) => `${pair.eventId}:${pair.discountCodeId}`),
  );
  const unused = linked.created.filter((pair) => !used.has(`${pair.eventId}:${pair.discountCodeId}`));
  if (unused.length === 0) return;
  await tx
    .delete(discountCodeEvents)
    .where(
      and(
        eq(discountCodeEvents.orgId, orgId),
        or(
          ...unused.map((pair) =>
            and(
              eq(discountCodeEvents.eventId, pair.eventId),
              eq(discountCodeEvents.discountCodeId, pair.discountCodeId),
            ),
          ),
        ),
      ),
    );
}

/**
 * The mode the writer locks a table's events in. A bike_rentals insert fires
 * `bike_rentals_event_window_guard`, which locks the event FOR UPDATE. Taken FOR SHARE first, that is
 * an upgrade, and an admin bike writer waiting FOR UPDATE on the same event deadlocks with it
 * (context/knowledge/patterns/event-row-lock-order.md). So the writer takes the trigger's mode up
 * front, in the same position and id order, and the trigger's lock is a re-lock.
 */
export function eventLockMode(table: TargetTableName): "share" | "update" {
  return table === "bike_rentals" ? "update" : "share";
}

/**
 * The events among `eventIds` with no operational window: a start date, end date or timezone
 * missing, which is when `event_operational_window` is NULL and the bike rental guard raises.
 */
async function undatedEvents(tx: Tx, orgId: string, eventIds: readonly (string | null)[]): Promise<string[]> {
  const ids = [...new Set(eventIds.filter((id): id is string => id !== null))];
  if (ids.length === 0) return [];
  const found = await tx
    .select({ id: events.id })
    .from(events)
    .where(
      and(
        eq(events.orgId, orgId),
        inArray(events.id, ids),
        or(isNull(events.startDate), isNull(events.endDate), isNull(events.timezone)),
      ),
    )
    .orderBy(events.id);
  return found.map((row) => row.id);
}

/**
 * Lock the org, then every event the rows are checked against in one statement ordered by id (the lock order of
 * givebutter-widgets-admin.ts and context/knowledge/patterns/event-row-lock-order.md), held to
 * commit. Returns the events that are archived now, whose rows must not be written (ADR-132).
 */
async function lockRowEvents(
  tx: Tx,
  orgId: string,
  rowEventIds: readonly unknown[],
  lock: "share" | "update" = "share",
): Promise<string[]> {
  await lockOrgKeyShare(tx, orgId);
  const eventIds = [...new Set(rowEventIds.filter((id): id is string => typeof id === "string"))];
  try {
    await assertEventsWritable(tx, orgId, eventIds, { lock });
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
  fence: Fence | undefined,
  orgId: string,
  targetTable: TargetTableName,
  rows: TargetRow[],
  idMap: IdMapWrite,
  prepare?: (tx: Tx) => Promise<TargetRow[]>,
  finish?: (tx: Tx, insertedIds: readonly string[]) => Promise<void>,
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
  await fencedTransaction(fence, async (tx) => {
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
    if (finish) await finish(tx, insertedIds);
    // Inside the fence: a run that lost the lease records neither its rows nor their mappings.
    const entries = insertedEntries(idMap, insertedIds);
    // The first rows under a key bind it to this table, in the same transaction (#2512).
    if (entries.length > 0) await bindKey(tx, orgId, idMap.mapKey, targetTable);
    await recordIdMap(tx, orgId, entries);
  }).catch((err: unknown) => {
    if (strict && isUniqueViolation(err))
      throw new Error(
        `"${targetTable}" already has a row for this target; reconcile the existing PlayaOS configuration, then re-run this table.`,
      );
    throw operatorError(targetTable, err);
  });
  return insertedIds;
}

/** The Postgres error inside a Drizzle query error: its SQLSTATE, and the constraint and table it names. */
function postgresErrorOf(err: unknown): { code: string; constraint?: string; table?: string } | null {
  for (let e: unknown = err; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const { code, constraint_name: constraint, table_name: table } = e as Record<string, unknown>;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code))
      return {
        code,
        ...(typeof constraint === "string" ? { constraint } : {}),
        ...(typeof table === "string" ? { table } : {}),
      };
  }
  return null;
}

/**
 * What the operator reads for a database error that escaped the writer's checks: the SQLSTATE,
 * constraint and table, never Drizzle's "Failed query … params" text, whose params can hold member
 * data. The full error goes to the server log only. Any other error passes through unchanged.
 */
function operatorError(targetTable: TargetTableName, err: unknown): unknown {
  const pg = postgresErrorOf(err);
  if (!pg) return err;
  logError(err, { action: "migration.writeTargetRows", extra: { targetTable, ...pg } });
  const named = [pg.constraint && `constraint ${pg.constraint}`, pg.table && `table ${pg.table}`].filter(Boolean);
  return new Error(
    `The database refused the ${targetTable} rows (SQLSTATE ${pg.code}${named.length > 0 ? `, ${named.join(", ")}` : ""}), so none of them were written. Fix the cause, then re-run ${targetTable}.`,
  );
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
  // Through the canonical row the pre-checks read (`canonicalTargetRow`), so what they checked is written.
  const rows = chunk.map((r) => toDrizzleRow(table, canonicalTargetRow(table, r)));
  const insert = tx.insert(table).values(rows as unknown as (typeof table.$inferInsert)[]);
  const key = getTableColumns(table)[keyColumn];
  if (!key) throw new Error(`Target table has no "${keyColumn}" key column`);
  const inserted = await (strict ? insert : insert.onConflictDoNothing()).returning({ id: key });
  return inserted.map((r) => String(r.id));
}
