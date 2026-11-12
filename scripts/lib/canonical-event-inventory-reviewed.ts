/**
 * Reviewed exceptions for the canonical-event consumer inventory (playa-0i3qp.11.5.11): files that
 * keep an annual read by design, each under the ADR-132 rule that allows it. A file whose annual
 * read fits no rule is a finding with an owner bead, never an entry here.
 *
 * An entry that stops classifying as a reviewed exception (the file migrated, or was deleted)
 * fails `--check`, so the list only shrinks.
 */
export const EXCEPTION_RULES = {
  "annual-scope-branch":
    "ADR-132 annual-scope branch: event-keyed on the event path; the year read runs only when the scope has no event",
  "mirror-writer": "annual compatibility mirror: the sanctioned writer or its main-event sync",
  "no-event-id-table": "year-keyed table with no event_id: the year is the row's whole scope",
  "display-only": "display-only year: shown or offered as an editable default, never scopes a query",
  "schema-type": "schema or type declaration of the annual tables; no read",
  "camp-year-lifecycle": "camp-year lifecycle: manages the camp_years rows themselves",
  "account-wide": "account-wide operation over every year's rows; no year is selected",
  "attendance-history": "years-attended history, annual-only under ADR-132",
  historical: "one-off historical backfill; never edited for the cutover",
  "year-wide-guard":
    "year-wide guard: reads every scope of a year to enforce a per-year invariant; each row keeps its own event",
  "test-fixture":
    "test that mocks, seeds through the sanctioned mirror, or forbids an annual read; it runs no product read",
  "reusable-document":
    "reusable year document: one event-less document serves every event of its year; each event keeps its own signatures",
  "past-years-archive":
    "earlier years' archive: rows placed before the scope's year (annual by year, events by their comparison year); the current scope is never read",
  "camp-year-rollup":
    "whole camp year: the year's annual rows plus every event of that year, each once; reconciles with getCampYearFinanceSummary",
  "sole-mapped-legacy-year":
    "legacy event-less rows of a year, read on an event path only by the year's sole camp-year mapping (ADR-128 provenance, soleMappedEventSql); goes with the annual fallback (ADR-132 Retirement of the annual fallback)",
  "main-event-carry":
    "the year's legacy main event carries its member_camp_years values while the writer mirrors it into the annual row (ADR-132 Tickets and vehicle passes, playa-0i3qp.11.5.2); goes with the annual fallback (ADR-132 Retirement of the annual fallback)",
  "year-shared-message":
    "year-wide message: an event-less broadcast of the year (a camp-wide send, or one sent before events existed) is listed for every event of the year by design",
} as const;

export type ExceptionRule = keyof typeof EXCEPTION_RULES;

export interface ReviewedException {
  readonly path: string;
  readonly rule: ExceptionRule;
  /** What the file does with the annual data, and why the rule allows it. */
  readonly reason: string;
}

function under(rule: ExceptionRule, entries: Record<string, string>): ReviewedException[] {
  return Object.entries(entries).map(([path, reason]) => ({ path, rule, reason }));
}

export const REVIEWED_EXCEPTION_ENTRIES: readonly ReviewedException[] = [
  ...under("year-wide-guard", {
    "packages/portal-data/src/members/accounts-promote-to-active.ts":
      "the promote batch reads every application of the year FOR UPDATE to refuse a profile with applications to several events; each promoted row keeps its own event_id (playa-0i3qp.11.5.3).",
  }),
  ...under("test-fixture", {
    "apps/portal/src/app/api/member/profile/route-scope.test.ts":
      "mocks the event reader, the participation lookup and the admin-team queries to pin that GET /api/member/profile reads the request scope's event or annual row and its admin teams (playa-0i3qp.11.2.66); it runs no product read.",
    "packages/portal-data/src/members/admin-bike-notifications.test.ts":
      "mocks dbAdmin and asserts the nudge's annual and event arms by their rendered SQL (playa-0i3qp.11.4.21); it runs no product read.",
    "e2e/helpers/main-event-seed.ts":
      "E2E seed: reads the org's camp_years rows only to pick startCampYear or activateCampYear, then writes the main event and participations through the camp-year lifecycle and writeParticipation (playa-0i3qp.11.5.19).",
    "apps/portal/src/app/admin/bookkeeping/setup/page-scope.test.tsx":
      "mocks the planning-year read and the db client to pin that year setup scopes fee tiers and pricing windows to the planning year's own event (closed playa-0i3qp.11.2.65).",
    "apps/platform/src/lib/migration-runner-camp-years.test.ts":
      "drives runMigration with mocked ports and member_camp_years table mappings to assert the camp-year steps' ordering; it runs no product read (playa-0i3qp.11.5.16).",
    "apps/portal/src/app/admin/shifts/page-auth.test.tsx":
      'asserts the shifts page\'s annual arm pairs "shifts"."year" with "shifts"."event_id" is null, and that the event arm has no year predicate.',
    "e2e/helpers/annual-mirror-seed.ts":
      "the e2e suite's one writer of the annual mirror: flags each write as a sanctioned mirror write (LEGACY_MIRROR_SETTING), and refuses any non-local database (playa-0i3qp.11.5.18).",
    "e2e/scripts/seed-supabase-users.ts":
      "seeds the local e2e stack's camp_years and member_camp_years rows through withAnnualMirrorWrite; no product read.",
    "apps/portal/src/app/admin/bookkeeping/page-auth.test.tsx":
      "mocks getActiveYear for the bookkeeping dashboard, a camp-year lifecycle page in ACTIVE_YEAR_READERS.",
    "apps/portal/src/app/admin/dashboard/dashboard-sources.test.ts":
      "guard: names getActiveYear, getFullYear and memberCampYears only in the FORBIDDEN list it checks dashboard sources against.",
    "apps/portal/src/app/admin/dues/page-auth.test.tsx":
      "mocks the year_required / no_active_year scope result to assert the dues page's no-active-year banner (an ACTIVE_YEAR_READERS surface).",
    "apps/portal/src/app/admin/dues/page-scope.test.tsx":
      "mocks getPlanningYear and the no-active-year banner to assert the dues page reads the request's event scope, not the active year.",
    "apps/portal/src/app/admin/kitchen/no-clock-year.test.ts":
      "guard: fails when a kitchen file calls getFullYear or getActiveYear.",
    "apps/portal/src/app/admin/shelters/page-auth.test.tsx":
      "guard: asserts no shelters or SAP page or action calls getActiveYear.",
    "apps/portal/src/app/admin/shifts/shift-actions.test-harness.ts":
      "harness mocks memberCampYears.findFirst and getActiveYear for the annual signup branch of the shift actions.",
    "apps/portal/src/app/api/member/onboarding-routes-scope.test.ts":
      "mocks getActiveYear and asserts the onboarding routes never call it on a scoped request.",
    "apps/portal/src/app/api/member/unregistered-member-scope.test.ts":
      "mocks getActiveYear and asserts the member routes take the request's scope for an unregistered member.",
    "packages/db/src/__tests__/account-deletion-cleanup.integration.test.ts":
      "seeds summer_camp_events and summer_camp_rsvps rows by id to assert account deletion removes them; no year scope is read.",
    "packages/db/src/__tests__/summer-camp-event-helpers.integration.test.ts":
      "seeds summer_camp_events and summer_camp_rsvps rows by id in a rolled-back transaction to assert the event helpers refuse another camp's caller; no year scope is read (playa-0i3qp.11.114).",
    "packages/db/src/__tests__/event-finances-backfill.integration.test.ts":
      "seeds annual finance rows and asserts the backfill copies them onto the year's main event.",
    "packages/db/src/__tests__/event-operations-backfill.integration.test.ts":
      "seeds annual operations rows and asserts the backfill copies them onto the year's main event.",
    "packages/db/src/__tests__/legacy-annual-write-guard.integration.test.ts":
      "tests the guard itself: unflagged member_camp_years / camp_years writes are rejected, flagged mirror writes land.",
    "packages/db/src/queries/member-list-enrichment.test.ts":
      "mocked member_camp_years rows across years feed the member list's attendance-history enrichment (attendance-history subject).",
    "packages/db/src/schema/kitchen-allergy-alerts-view.test.ts":
      "guard: the annual kitchen_allergy_alerts view definition and migration must not derive its year from the clock.",
    "packages/portal-data/src/payments/admin-reads.test.ts":
      "mocks getAnnualPaymentStatus beside getEventUserPaymentStatus to assert each scope kind calls its own reader.",
    "src/__tests__/active-year-wrapper-closure.test.ts":
      "the active-year wrapper closure check; its fixtures name active-year readers as source text and it runs no product read.",
    "src/__tests__/legacy-camp-year-authority.test.ts":
      "the legacy camp-year authority ratchet; it reads source text to fail new active-year or clock-year readers.",
    "src/__tests__/legacy-camp-year-modules.ts":
      "the legacy camp-year guards' shared AST helpers and module list; it parses source text and runs no product read.",
  }),
  ...under("past-years-archive", {
    "packages/portal-data/src/documents/member-past-resources.ts":
      "a member's past resource documents (playa-0i3qp.11.2.68), two arms. Line 47, annual: event_id IS NULL and year < the scope's year. Line 43, events: the member's participated published or archived events, other than the current one (line 41), placed by comparison year (line 27: legacy source year, else start-date year, else the document's year) before the scope's year. The current scope is never read.",
  }),
  ...under("camp-year-rollup", {
    "apps/portal/src/app/admin/bookkeeping/export-actions.ts":
      "the bookkeeping year export (playa-0i3qp.11.3.23). Dues, budget, vendors and vendor payments come from getCampYearLedger. Fee tiers, scholarships, shelters, shifts, tasks and menu items take inCampYear (line 37): the year's annual rows (line 38, year = Y and event_id IS NULL) or the rows of the ledger's events (line 39, inArray(event_id, that list)), each once, with an Event column. Line 86 reads member_camp_years and line 117 inventory_items, which have no event_id; the Members tab's attendance and the Attending Members count are the year's member_camp_years rows, as the summary cards' memberCount is.",
    "packages/db/src/queries/camp-year-ledger.ts":
      "the bookkeeping year export's rows (playa-0i3qp.11.3.23). The event list is getCampYearEvents(orgId, year), the summary's placement rule; each source ORs its annual arm with inArray(event_id, that list). Line 39 is budget_items' annual arm: year = Y and budget_items.event_id IS NULL. Line 57 is vendor_payments' annual arm: the paid vendor's year = Y and vendor_payments.event_id IS NULL (vendors has no event_id). Line 77 is the vendor list: the year's vendors (no event_id on vendors) plus every vendor paid by an event of the list.",
  }),
  ...under("annual-scope-branch", {
    "packages/portal-data/src/gates/server.ts":
      "fetchGateCheckInput takes the resolved read scope (playa-0i3qp.11.4.8). An event scope reads the event's participation, dues payments, required documents (eventRequiredDocumentSql) and shelters (shelters.event_id). Only the annual scope, which arises for a year with no event, reads the year: line 43 the year's event-less waivers (documents.event_id IS NULL, as gates/bulk.ts reads them; playa-0i3qp.11.122), line 132 member_camp_years, line 182 member_dues_status (its latest-active-year pin is playa-0i3qp.11.123), and line 242 the year's event-less RV shelters (shelters.event_id IS NULL, as gates/bulk.ts reads them; playa-0i3qp.11.104).",
    "packages/portal-data/src/members/admin-bike-notifications.tsx":
      "nudgeBikeInterest takes the route's resolved scope (playa-0i3qp.11.4.21). An event scope reads that event's participations, its bike answers (listBikeInterestForEvent), its shelters (shelters.event_id) and its documents and signatures; member_camp_years and the year's event_id IS NULL shelters and documents are read only when the scope has no event.",
    "packages/portal-data/src/gates/bulk.ts":
      "fetchEventMemberReadiness is the event path, keyed by eventId; its legacy event-less admin teams count only for the year's sole camp-year mapping (soleMappedEventSql, playa-0i3qp.11.101). fetchAllMemberReadiness runs only on annual scope (the readiness report's annual arm) and reads the year's annual documents, admin teams and shelters (event_id IS NULL) and member_camp_years. Its dues lines come from annualDuesLinesFor, owned by playa-0i3qp.11.99 (playa-0i3qp.11.2.62).",
    "packages/db/src/queries/dues-paid-flags.ts":
      "annualDuesLinesFor is an annual arm itself (year = Y and event_id IS NULL, as member_dues_status and get_amount_paid count them): getAnnualMemberDuesStatus and the readiness report's annual arm use it only when the scope has no event; event reads use event_member_dues_status (playa-0i3qp.11.99).",
    "packages/db/src/queries/profiles.ts":
      "Each year read is an annual arm or attendance history (playa-0i3qp.11.2.69). listProfiles filters attendance through event_participations when an eventId is given, and through the year's member_camp_years row only without one; its shift filter is the event's shifts or the year's event-less ones. getMemberListEnrichment's event arm takes attendance and shelter-wizard state from the event's participation (camp_participation_details) and shelters by event_id; its annual arm reads the year's member_camp_years row and the year's event-less shelters. yearsAttended and the directory detail's years are the years-attended history ADR-132 names annual-only, bounded at the current calendar year because that bound is what makes attendance past.",
    "packages/db/src/queries/finance-summary.ts":
      "getAnnualYearFinanceRollups is the annual bookkeeping rollup only (playa-0i3qp.11.3.22): dues, budget and vendor payments filter event_id IS NULL, vendors has no event_id, and memberCount is the year's member_camp_years mirror; event rollups come from event-finance-summary.",
    "packages/db/src/queries/annual-rows.ts":
      "annualRows is the annual arm itself (year = Y and event_id IS NULL), so an annual read never returns an event's rows; yearOrEventRows takes the event's rows by eventId and calls annualRows only when there is no event (playa-0i3qp.11.100).",
    "packages/portal-data/src/shifts/member-mobile.ts":
      "mobile self-signup reads the member_camp_years travel window only for an annual shift (event_id null); an event shift always takes the locked participation, and a missing row is refused as not a participant.",
  }),
  ...under("no-event-id-table", {
    "packages/db/src/__tests__/packing-per-year.integration.test.ts":
      "seeds and reads packing_item_status by (user, year); the table has no event_id (ADR-071 per-year packing season).",
    "packages/portal-data/src/queries/packing-unpack-all-races.integration.test.ts":
      "reads packing_item_status by (user, year) to prove unpack-all locking; the table has no event_id (ADR-071).",
    "packages/db/src/queries/packing-composition.ts":
      "personal packing state: packing_item_status has no event_id and is keyed by (user, year), the ADR-071 per-year packing season.",
    "packages/db/src/queries/packing-organizer.ts":
      "personal packing state: packing_item_status has no event_id and is keyed by (user, year), the ADR-071 per-year packing season.",
    "packages/db/src/queries/packing-placement.ts":
      "personal packing state: packing_item_placements and packing_item_status have no event_id and are keyed by (user, year) (ADR-071).",
  }),
  ...under("display-only", {
    "apps/portal/src/app/admin/bookkeeping/components/start-camp-year-button.tsx":
      "the year input starts at the clock year and the admin can change it before startCampYear; it scopes no query.",
    "apps/wafflecamp-mobile/app/(member)/profile/edit.tsx":
      "the years-attended picker offers 2021 up to the clock year as options; attendance history is annual-only and the list scopes no query.",
    "src/components/marketing/marketing-footer.tsx": "the copyright notice shows the clock year.",
    "src/config/app-config.ts": "the copyright string shows the clock year.",
    "apps/wafflecamp-mobile/hooks/use-dashboard.ts":
      "imports only localDateKey, a local date-key formatter, from lib/camp-year; no year is read.",
    "apps/wafflecamp-mobile/hooks/use-shifts.ts":
      "imports only localDateKey, a local date-key formatter, from lib/camp-year; no year is read.",
    "apps/wafflecamp-mobile/lib/home-dates.ts":
      "imports only localDateKey, a local date-key formatter, from lib/camp-year; no year is read.",
    "apps/wafflecamp-mobile/lib/queries/shifts.ts":
      "imports only localDateKey, a local date-key formatter, from lib/camp-year; no year is read.",
  }),
  ...under("schema-type", {
    "apps/portal/src/app/member/profile/profile.types.ts":
      "type-only import of AttendanceResponse from queries/camp-years.",
    "apps/portal/src/app/member/profile/profile-transforms.ts":
      "type-only import of AttendanceResponse from queries/camp-years.",
    "apps/wafflecamp-mobile/types/database.ts": "generated Supabase types, which include the annual tables.",
    "src/types/database.types.ts": "generated Supabase types, which include the annual tables and views.",
    "packages/db/src/schema/camp-years.ts": "Drizzle declarations of camp_years and member_camp_years.",
    "packages/db/src/schema/relations.ts": "Drizzle relations that name the camp_years and member_camp_years tables.",
    "packages/db/src/schema/summer-camp.ts": "Drizzle declarations of summer_camp_events and summer_camp_rsvps.",
    "packages/db/src/schema/views.ts":
      "SQL view declarations over member_camp_years and camp_years (the annual ledger views).",
    "packages/db/src/schema/schema.ts": "the schema barrel that re-exports the annual table declarations.",
    "packages/db/src/queries/index.ts":
      "the queries barrel re-exports ./camp-years; the CAMP_YEAR_HELPERS ratchet holds the barrel and its importers.",
    "packages/portal-data/src/queries/index.ts":
      "the queries barrel re-exports ./camp-years; the CAMP_YEAR_HELPERS ratchet holds the barrel and its importers.",
  }),
  ...under("historical", {
    "scripts/sql/playa-0i3qp.24-backfill-main-event-interest.sql":
      "one-off SQL that copied member_camp_years bike interest onto the main event (playa-0i3qp.24).",
  }),
  ...under("account-wide", {
    "apps/portal/src/app/admin/accounts/detect-duplicates.ts":
      "Detects duplicate accounts org-wide; array_agg(applications.year) only lists each profile's application years for display and picks no single year.",
    "apps/portal/src/app/admin/accounts/duplicates-tab.tsx":
      'The duplicate-accounts tab only shows each profile\'s attended camp years (`profile.campYears.join(", ")`) as a cross-year display field. It runs no year-scoped query.',
    "apps/portal/src/app/admin/accounts/merge-wizard.tsx":
      "scoreProfile counts profile.campYears.length to rank which duplicate account to keep as merge primary; account-wide across all years, no year selected.",
    "packages/db/src/queries/applications.ts":
      "countApplicationsByStatusAndYear groups every application by status and year for the MCP summary resource; no year is selected.",
    "packages/portal-data/src/members/accounts-admin.ts":
      "Raw SQL counts member_camp_years rows per profile (camp_year_count) across all years for duplicate-account review; no single year is chosen.",
    "packages/portal-data/src/members/accounts-detect-duplicates.ts":
      "Duplicate-account detection across the org; array_agg(applications.year) only reports each profile's application years and selects no year.",
    "packages/portal-data/src/members/accounts-merge.ts":
      "`mergeCampProfiles` moves the duplicate's `member_camp_years` rows to the primary across all years, using `flagLegacyMirrorWrite`. It selects no single year.",
    "packages/portal-data/src/members/delete-account.ts":
      "PERSONAL_TABLES lists member_camp_years among the tables wiped when an account is deleted; it covers every year and selects none.",
  }),
  ...under("camp-year-lifecycle", {
    "packages/portal-data/src/settings/camp-year-event.ts":
      "the year -> event resolver itself (playa-0i3qp.11.5.13): line 35 reads event_migration_mappings where source_table = 'camp_years' and source_key = the year, joined to events, and returns the year's mapped event (blocked when more than one mapping row exists); it reads no annual row.",
    "apps/platform/src/lib/migration-camp-years.ts":
      "The platform importer reads source camp_years rows to open each imported year (openImportedCampYear) and complete it to its source status; member rows are written as event participation through importMemberCampYears, never member_camp_years (playa-0i3qp.11.5.16).",
    "packages/portal-data/src/participation/import-camp-years.ts":
      "Opens or provisions each imported camp year with its event, reads the org's camp_years statuses for those years, and writes each member row through writeParticipation with scope { eventId } (playa-0i3qp.11.5.16).",
    "apps/portal/src/app/admin/settings/years/page.tsx":
      "The year-management page lists the org's camp_years rows and counts each year's vendors, inventory, discount codes and important dates; the dates count spans every date of the camp year, event-linked ones included, by design.",
    "apps/portal/src/app/admin/bookkeeping/archive/[year]/page.tsx":
      "Reads the camp_years row by year to check the year is finalized before showing its archive summary; it manages the camp year itself.",
    "apps/portal/src/app/admin/bookkeeping/archive/page.tsx":
      'Lists the org\'s finalized `campYears` rows (`eq(campYears.status, "finalized")`) and their year financial summaries. This is camp-year lifecycle and archive listing.',
    "packages/portal-data/src/org/event-writes.ts":
      'lifecycleTargetYear reads event_migration_mappings with sourceTable "camp_years" to find the camp year whose lifecycle owns an event; it is about the year-to-event lifecycle link.',
    "packages/portal-data/src/settings/camp-year-event-id.ts":
      'campYearEventId deterministically derives a camp year\'s main event id and slug from "camp_years:<orgId>:<year>" for the canonical backfill and lifecycle; it queries no tables.',
    "packages/portal-data/src/settings/camp-year-event-sync.ts":
      "It syncs the `camp_years` row (`readCampYear`, `mappedYearEventId`, `linkYearEvent`) with the year's main event and its `legacy_camp_year_details` provenance. This is lifecycle code, ADR-132 amendment `.11.5.6`.",
    "packages/portal-data/src/settings/camp-year-lifecycle-reads.ts":
      "Reads camp_years rows themselves: the active year, the latest planning year, and whether the org has any camp_years rows.",
    "packages/portal-data/src/settings/camp-year-lifecycle.ts":
      "Creates, activates, finalizes, rolls over, resyncs and lists camp_years rows (via flagLegacyMirrorWrite) and keeps each year's main event in step.",
  }),
  ...under("annual-scope-branch", {
    "apps/portal/src/app/api/member/directory/route.ts":
      "attending reads event_participations by event id on the event path; the member_camp_years year join (no event_id) runs only on the annual scope. Admin teams follow adminTeamScopeOf(scope), and the unfiltered member_camp_years read is the years-attended history.",
    "apps/portal/src/app/api/member/profile/route.ts":
      "Participation reads and writes go through the request scope (event or annual); admin teams follow adminTeamScopeOf(scope). The camp-years import is getYearsAttended, the years-attended history that ADR-132 names annual-only.",
  }),
  ...under("annual-scope-branch", {
    "apps/portal/src/app/member/dashboard/queries/dues.ts":
      'hasPaidBaseDues reads eventMemberDuesStatus for scope.kind === "event"; the memberDuesStatus year read (a view with no event_id) runs only on the annual scope.',
    "apps/portal/src/app/member/dashboard/queries/shelter.ts":
      "shelterScope is eq(shelters.eventId) for an event scope; `event_id is null and year = scope.year` is the annual arm.",
    "packages/portal-data/src/bikes/waiver-scope.ts":
      "loadBikeWaiverStatus reads the event's waiver and signatures by eventId; `isNull(event_id)` plus `year = scope.year` is the annual arm.",
    "packages/portal-data/src/members/directory-options.ts":
      "loadDirectoryOptions matches the self shelter by eventId with scope.eventId; without one it matches by scope.year alone and so also counts a same-year event shelter. That is a product decision recorded under playa-0i3qp.11.4.9.",
    "apps/portal/src/app/admin/budget/page.tsx":
      "budgetItemsInScope uses eq(eventId) for event scope, else eq(year)+isNull(eventId). vendors year filters (lines 111, 269) are R3, since vendors has no event_id.",
    "apps/portal/src/app/admin/calendar/actions.ts":
      "loadSyncRows reads eventParticipations by scope.event.id for an event scope; the memberCampYears year read runs only when the scope is annual (syncBirthdays, syncTravelDates).",
    "apps/portal/src/app/admin/dashboard/sections/dashboard-header.tsx":
      'daysToGate returns the event startDate when scope.kind === "event"; only the annual path reads campYears.startedAt for scope.year.',
    "apps/portal/src/app/admin/documents/page.tsx":
      'scope.kind === "event" reads documents by eventId; otherwise eq(documents.year, scope.year) with isNull(documents.eventId). scope.year in the upload dialog is a form default (R4).',
    "apps/portal/src/app/admin/headcounts/[date]/page.tsx":
      'Page picks loadEventDate (event participations by eventId) when scope.kind === "event"; loadAnnualDate reads member_camp_years for the year only on the annual scope.',
    "apps/portal/src/app/admin/headcounts/arrivals/page.tsx":
      'Event scope calls loadEventArrivals (listHeadcountEventRoster by eventId); loadAnnualArrivals reads attending memberCampYears only for scope.kind === "annual".',
    "apps/portal/src/app/admin/headcounts/dietary/page.tsx":
      '`loadAnnualDietaryMembers` reads `memberCampYears` by year only when `scope.kind !== "event"`. The event path is `listHeadcountEventRoster(orgId, scope.event.id)`.',
    "apps/portal/src/app/admin/important-dates/page.tsx":
      "scopeCondition is eq(importantDates.eventId) for an event scope, else and(eq(year), isNull(eventId)) for annual.",
    "apps/portal/src/app/admin/members/[id]/member-add-ons-panel.tsx":
      "memberAddOns uses eq(eventId) when eventId is set, else and(eq(year), isNull(eventId)); add-on definitions use the definitionScope helper with the same split.",
    "apps/portal/src/app/admin/payments/dues-lines-scope.ts":
      "`duesLinesInScope` uses `eq(duesPayments.eventId, \u2026)` when `scope.eventId` is set. Otherwise it uses `and(eq(duesPayments.year, \u2026), isNull(duesPayments.eventId))`.",
    "apps/portal/src/app/admin/roster/build-week/page.tsx":
      "loadBuildWeekRoster returns listEventBuildWeekRoster(scope.event.id) for an event; the member_camp_years year read runs only on the annual path.",
    "apps/portal/src/app/admin/roster/strike-crew/page.tsx":
      "Event scope returns listEventStrikeCrewRoster(orgId, scope.event.id); the memberCampYears year query runs only on the annual path.",
    "apps/portal/src/app/admin/sap/actions.ts":
      "`inScope` uses `eq(table.eventId, scope.eventId)` for an event. The annual else-branch is `and(isNull(table.eventId), eq(table.year, \u2026))`. `lockSapDayKey` uses an event key when `scope.eventId` is set and a year key otherwise.",
    "apps/portal/src/app/admin/sap/page.tsx":
      "inScope uses eq(table.eventId) when scope.eventId is set, else and(isNull(eventId), eq(year)); the page builds scope.eventId only for an event scope.",
    "apps/portal/src/app/admin/scholarships/page-data.ts":
      "scholarshipsInScope uses scholarships.eventId when scope.eventId is set; otherwise year plus isNull(eventId).",
    "apps/portal/src/app/admin/settings/add-ons/actions.ts":
      "`ownedByScope` returns `eq(addOns.eventId, \u2026)` for an event scope. The year predicate `and(eq(addOns.year, \u2026), isNull(addOns.eventId))` runs only for annual scopes. The insert stores `year` as provenance next to `eventId`.",
    "apps/portal/src/app/admin/settings/commitments/actions.ts":
      "ownedByScope is eq(commitments.eventId) for an event scope, else and(eq(year), isNull(eventId)); the insert's year field is only provenance.",
    "apps/portal/src/app/admin/settings/fees/fee-scope.ts":
      "`feeTierScope` returns `eq(feeTiers.eventId, \u2026)` for an event scope. The `year` plus `isNull(eventId)` predicate is the annual branch.",
    "apps/portal/src/app/admin/settings/givebutter-widgets/data.ts":
      "loadWidgetSettings filters by eventId when given, else and(isNull(eventId), eq(year)).",
    "apps/portal/src/app/admin/shelters/shelter-scope.ts":
      "`shelterScopeWhere` and `feeScopeWhere` use `eventId` when `scope.eventId` is set. The year-plus-`isNull(eventId)` predicate is the annual branch. `shelterRowInScope` branches the same way.",
    "apps/portal/src/app/admin/shifts/page.tsx":
      "importantDates condition is eq(eventId) for an event scope, else and(eq(year), isNull(eventId)).",
    "apps/portal/src/app/admin/shifts/scope-attendance.ts":
      "scopeAttendance reads eventParticipations when scope.eventId is set; annualAttendance (memberCampYears by year) runs only when !scope.eventId.",
    "apps/portal/src/app/admin/shifts/shelter-scope-where.ts":
      "`shelterScopeWhere` is `scope.eventId ? eq(shelters.eventId, \u2026) : and(eq(shelters.year, \u2026), isNull(shelters.eventId))`.",
    "apps/portal/src/app/admin/tasks/page.tsx":
      "taskScopeCondition is eq(tasks.eventId) for an event scope, else and(eq(year), isNull(eventId)).",
    "apps/portal/src/app/admin/tickets/ticket-rows.ts":
      "loadTicketRows sends an event scope to loadEventRows(eventId); loadAnnualRows (memberCampYears by year) runs only for the annual scope.",
    "apps/portal/src/app/admin/vehicle-passes/vehicle-pass-rows.ts":
      "`loadVehiclePassRows` calls `loadEventRows(orgId, scope.event.id)` for event scopes. `loadAnnualRows` reads `memberCampYears` by year only for annual scopes.",
    "apps/portal/src/app/admin/vendors/actions.ts":
      "vendors has no event_id (roster by year); the vendorQuotes/budgetItems year checks sit in the eventId === null branch, and the quote upsert has an event conflict key.",
    "apps/portal/src/app/api/member/shelter/route.ts":
      "sheltersInScope uses eq(eventId) for an event, else and(isNull(eventId), eq(year)); fee scopes are { year: null, eventId } or { year, eventId: null }.",
    "apps/portal/src/app/member/commitments/queries.ts":
      "`getMemberCommitmentValues` uses `eq(memberCommitments.eventId, eventId)` when `eventId` is passed. The year plus `isNull(eventId)` predicate is the annual branch.",
    "apps/portal/src/app/member/pay-dues/queries.ts":
      "Every year read is the non-event arm of an eventId ternary: memberDuesStatus, shelters, scholarships, widgets, add-ons, fee tiers, and loadAnnualTransportRow versus the event participation query.",
    "apps/portal/src/app/member/pay-rv-fees/queries.ts":
      "`widgetScope` uses `eq(givebutterWidgets.eventId, scope.eventId)` for event scopes. The year plus `isNull(eventId)` predicate is the annual branch.",
    "apps/portal/src/lib/dues-tiers.ts":
      "getDuesTiers filters fee_tiers by eventId when given; eq(feeTiers.year) with isNull(eventId) applies only when no eventId is passed.",
    "apps/portal/src/lib/scope-attendees.ts":
      '`listScopeAttendees` returns early for `scope.kind === "event"` from `eventParticipations`. The `memberCampYears` year read runs only on the annual path.',
    "packages/db/src/queries/scholarships.ts":
      "listScholarships has an eventId filter; the year filter pairs with the annualOnly (isNull eventId) option for the annual path.",
    "packages/db/src/queries/shelter-preference.ts":
      '`shelterScopeCondition` uses `eq(shelters.eventId, \u2026)` for `kind: "event"`. The `isNull(eventId)` plus `year` predicate runs only for `kind: "annual"`.',
    "packages/portal-data/src/applications/application-scope.ts":
      "applicationScopeCondition uses applications.eventId when scope.eventId is set; otherwise year plus isNull(eventId).",
    "packages/portal-data/src/applications/capacity.ts":
      "getApprovedApplicationCount counts eq(applications.eventId) when scope.eventId is set, else and(eq(year), isNull(eventId)).",
    "packages/portal-data/src/applications/next-interviewer.ts":
      "selectNextInterviewer counts pending applications by eventId first; year plus isNull(eventId) is used only when the scope has no event.",
    "packages/portal-data/src/dues/definition-scope.ts":
      "`definitionScope` uses `eq(table.eventId, \u2026) OR (eventId IS NULL AND year IS NULL)` for an event. The `eq(table.year, \u2026)` plus `isNull(eventId)` predicate is the annual branch.",
    "packages/portal-data/src/dues/select-member-tier.ts":
      "feeTiers, memberRowScope and definitionScope use eventId when set, else and(year, isNull(eventId)); loadTransportMode reads member_camp_years only when !scope.eventId.",
    "packages/portal-data/src/email/contact-sync-admin.ts":
      "`contactSyncScope` branches on `scope.eventId`. The event path reads `events`. The `campYears` active-year guard (`memberDuesStatusYearGuard`) runs only when `!scope.eventId`.",
    "packages/portal-data/src/email/resend-contact-rows.ts":
      "loadSyncRows calls loadEventRows (participations, event dues view) when scope.event is set; loadAnnualRows (member_camp_years, annual view) runs only without an event.",
    "packages/portal-data/src/givebutter/processors/dues-helpers.ts":
      "`resolveTierDues` uses `eventId ? eq(feeTiers.eventId, eventId) : and(isNull(feeTiers.eventId), eq(feeTiers.year, year))`.",
    "packages/portal-data/src/givebutter/processors/ticket-activation.ts":
      "Ticket-line scope is eq(duesPayments.eventId) when scope.eventId is set, else and(isNull(eventId), eq(year)); applyProfileLifecycle gets { year, eventId } or { year }.",
    "packages/portal-data/src/kitchen/scope.ts":
      "eventRowScope uses table.eventId for an event; year plus isNull(eventId) applies only when scope.eventId is null.",
    "packages/portal-data/src/members/admin-export.ts":
      "inScope uses eventId for an event scope; year plus isNull(eventId) is annual only. Attendance reads eventParticipations by eventId, else memberCampYears by year.",
    "packages/portal-data/src/members/admin-operations.ts":
      'targetYear validates camp_years only in the annual branch; line 284 uses `"eventId" in resolved ? resolved : { year: await targetYear(...) }`. Event scopes skip it.',
    "packages/portal-data/src/members/directory.ts":
      "`hasPaidBaseDuesInScope` and `getDirectoryAttendance` read `eventMemberDuesStatus` / `eventParticipations` for events. The `memberDuesStatus` / `memberCampYears` year reads are the annual branch. `getDirectoryYearsAttended` is R9.",
    "packages/portal-data/src/onboarding/progress.ts":
      "Givebutter widgets: eq(givebutterWidgets.eventId) for an event scope, else and(eq(year), isNull(eventId)); a null scope stays incomplete and never uses the clock.",
    "packages/portal-data/src/payments/member-refund-ledger.ts":
      "readMemberRefundLedger uses eq(duesPayments.eventId) when ledger.eventId is set, else and(eq(year), isNull(eventId)).",
    "packages/portal-data/src/payments/refund-scholarships.ts":
      "scholarshipScopeOfLine matches by line.eventId when set; the year plus isNull(eventId) match runs only for an annual line (eventId null).",
    "packages/portal-data/src/queries/event-logistics.ts":
      'listUnsureDateMembers and countUnsureDateMembers branch on scope.kind === "event" (eventParticipations); unsureAnnualWhere (memberCampYears by year) is the annual arm.',
    "packages/portal-data/src/queries/member-groups-dashboard.ts":
      '`scopedShifts` and `readTravel` take the event path (`"eventId" in scope`). The `memberCampYears` year read and `shiftScopeWhere({year})` run only for the year scope.',
    "packages/portal-data/src/queries/sap.ts":
      "inScope and rowScope use eventId when present; year plus isNull(eventId) is annual only. getSapRoster calls getEventSapRoster for an event, else memberCampYears by year.",
    "packages/portal-data/src/scholarships/admin-read.ts":
      "getScholarshipStats uses eq(scholarships.eventId) when eventId is set, else and(eq(year), isNull(eventId)).",
    "packages/portal-data/src/scholarships/tier-mapping.ts":
      "resolveScholarshipTierMapping filters fee_tiers by eventId when scope has eventId; year plus isNull(eventId) otherwise. scholarshipScopeKey labels only.",
    "packages/portal-data/src/services/fee-calculator.ts":
      "`tierScopeWhere` uses `eq(feeTiers.eventId, \u2026)` when `scope.eventId` is set. Otherwise it uses `isNull(eventId)` plus year. The `discountCodes.year` read (R3) is refused for events (`EVENT_DISCOUNT_REFUSED`).",
    "packages/portal-data/src/settings/admin.ts":
      "feeTierScope is eq(feeTiers.eventId) when scope.eventId is set, else and(eq(year), isNull(eventId)).",
    "packages/portal-data/src/settings/givebutter-widgets-admin.ts":
      "`widgetScope` uses `eq(givebutterWidgets.eventId, \u2026)` when `scope.eventId` is set. Otherwise it uses year plus `isNull(eventId)`. Upsert stores `year: eventId ? null : scope.year`.",
    "packages/portal-data/src/shelters/member-page.ts":
      "`inScope` is `scope.eventId !== undefined ? eq(shelters.eventId, \u2026) : and(isNull(shelters.eventId), eq(shelters.year, \u2026))`.",
    "packages/portal-data/src/shelters/owner.ts":
      "addonFeeWhere, assignShelterAddon and the duplicate-shelter lookup use eventId when set, else and(isNull(eventId), eq(year)); fee tiers add isNull(eventId) on the annual branch.",
    "packages/portal-data/src/shelters/payer-requests.ts":
      "requestPayerShelter sends an eventId to requestEventPayerShelter (event_id keyed); the camp_years/year reads use isNull(eventId) on the annual branch only.",
    "packages/portal-data/src/shifts/admin-workflow.ts":
      "loadTravelWindows reads event participations when shift.eventId is set; member_camp_years by shift.year only for untagged shifts. shelterScopeWhere uses eventId, else year+isNull(eventId).",
    "packages/portal-data/src/shifts/planner.ts":
      "`getShiftPlannerData` picks `loadEventMembers` when `eventId` is set, else `loadAnnualMembers` (`memberCampYears` by year). `shelterScopeWhere` has the same eventId-or-year branch.",
    "packages/portal-data/src/shifts/scope-travel.ts":
      "getShiftScopeTravel reads eventParticipations when scope.eventId is set; the member_camp_years year read runs only without an event.",
    "packages/portal-data/src/shifts/scope.ts":
      "shiftScopeWhere returns eq(shifts.eventId, scope.eventId) when set; year plus isNull(shifts.eventId) is the annual-only arm.",
    "packages/portal-data/src/shifts/signup-guards.ts":
      "`signUpMemberForShift` sets `annualYear` only when there is no `eventId`. Event shifts use `eq(shifts.eventId, \u2026)` and `loadShiftEventParticipation`. The `memberCampYears` and `shifts.year` reads run only for annual signups.",
    "services/api/src/routes/embed/dues-widgets.ts":
      "duesWidgetScopeCondition uses givebutterWidgets.eventId for an event scope; year plus isNull(eventId) applies only for the annual scope from resolveDuesWidgetScope.",
  }),
  ...under("no-event-id-table", {
    "apps/portal/src/app/admin/kitchen/page.tsx":
      "Event scope uses getEventKitchenAllergyAlerts; the annual branch reads the kitchen_allergy_alerts view by year, a view with no event_id. scope.year in alert rows is display only.",
    "apps/portal/src/app/admin/settings/discounts/discount-scope.ts":
      "discount_codes has no event_id. The annual branch filters by year; the event branch uses discount_code_events.",
    "apps/portal/src/app/admin/shelters/page.tsx":
      "member_dues_status (annual ledger view, no event_id) is read by year only when shelterScope.eventId is unset; an event scope skips it.",
    "packages/db/src/queries/vendors.ts":
      "Every year predicate (eq(vendors.year), vendorUnattributedInYear) is on vendors, which has no event_id; the event path uses vendorQuotes/vendorPayments eventId.",
  }),
  ...under("mirror-writer", {
    "apps/portal/src/app/admin/members/actions.ts":
      "inviteUser writes attendance via writeParticipation with a year scope (annualAttendanceYear refuses event scopes); getYearsAttended is attendance history (R9).",
    "packages/portal-data/src/members/admin-import.ts":
      "The import writes the annual row for the payload's `year` through `writeParticipation` with `scope: {year}` and `create:false`. The `campYears` read only checks that the chosen year exists.",
    "packages/portal-data/src/members/main-event-sync.ts":
      "Locks (lockMemberYear) and reads the member's member_camp_years row for the year, and writes writeAnnualMirror, to mirror an admin edit onto the year's main event.",
    "packages/portal-data/src/participation/mirror.ts":
      "Annual member_camp_years participation writer: lockMemberYear and mirror a year write onto the year's main event (findMainEvents via legacy_camp_year_details). AnnualInsert is a type.",
    "packages/portal-data/src/participation/write.ts":
      "This is the shared participation writer. `writeYearScope` locks, reads and upserts `member_camp_years` and mirrors it onto the year's main event. `mainEventYear` and `eventOwnedYears` support that sync.",
    "packages/portal-data/src/participation/year-ticket-fields.ts":
      "Writes ticket and vehicle-pass fields through writeParticipation with scope { year } (member-year lock, main-event mirror), then reads back the member_camp_years row.",
    "packages/portal-data/src/queries/member-groups-edit.ts":
      "Travel dates are written through writeParticipation with a { year } or { eventId } scope; memberCampYears is imported type-only ($inferInsert). The writer owns the mirror and locks.",
  }),
  ...under("attendance-history", {
    "apps/portal/src/app/member/dashboard/sections/profile-section.tsx":
      "Only use is getYearsAttended(profileId, orgId) from camp-years, the years-attended history that ADR-132 names annual-only.",
    "packages/portal-data/src/queries/camp-years.ts":
      "getYearsAttended lists the member's member_camp_years years (years-attended history); eventOwnedYears and eventAttendedYears read event data, and buildCampYearMap is pure.",
  }),
  // playa-0i3qp.11.100 PR3: the files its annual-filter audit fixed or confirmed, each with the
  // lines the scanner flags.
  ...under("annual-scope-branch", {
    "packages/db/src/queries/logistics.ts":
      "getLogisticsSummary is the annual reader: its only caller (v1 logistics summary) reads getEventLogisticsSummary when the scope is an event, and the event-keyed tables use annualRows. Lines 105, 119 and 133 count member_camp_years (no event_id) for the year. listUnsureDateMembers (line 213) requires the year; the v1 unsure-dates route resolves the scope first and reads the event's participants for an event.",
    "packages/db/src/queries/shelters.ts":
      "Line 74 (assignmentInYearedScope) and line 218 (listShelters) take the event's shelters by eventId; the year read is the annual arm, paired with isNull(shelters.eventId) on the same predicate.",
    "packages/portal-data/src/queries/bike-interest-admin.ts":
      "listAdminBikeInterest is the annual reader: the v1 route resolves the scope (the configured year when no param is sent) and reads listAdminBikeInterestForEvent for an event. Line 82 reads member_camp_years (no event_id) for that annual year.",
    "packages/portal-data/src/meetings/notifications.ts":
      "sendMeetingInvitations invites an event meeting's confirmed participants by eventId; the member_camp_years year read (line 62) runs only for a meeting with no event.",
    "packages/portal-data/src/members/bootstrap.ts":
      "Line 209 (gate plan) reads member_camp_years only after the event branch returned; the dashboard meetings read is eq(meetings.eventId) for an event and annualRows otherwise.",
    "packages/portal-data/src/members/mobile-dashboard.ts":
      "Line 48 reads member_dues_status (a view with no event_id) only without scope.eventId, which reads event_member_dues_status; line 74 reads member_camp_years only when scope.kind is annual.",
    "packages/portal-data/src/payments/admin-pages.ts":
      "Lines 122 (scholarships) and 158 (dues payments) take the event's rows by eventId; the year read is the annual arm, paired with isNull(event_id) on the same predicate.",
    "packages/portal-data/src/payments/member-page.ts":
      "Line 78 (donation widget) takes the event's widget by eventId, else year plus isNull(givebutterWidgets.eventId). Payment history joins dues lines by eventId or annualRows.",
    "packages/portal-data/src/sheetdb/unified-export.ts":
      "buildUnifiedExportTabs reads readEventExportSources when the resolved scope has an eventId (syncGoogleSheets passes the scope resolveDefaultSyncScope chose); lines 442 (member_camp_years) and 500 (member_dues_status, no event_id) are in readAnnualExportSources.",
    "packages/portal-data/src/shelters/social.ts":
      "The member list for an event shelter joins its event's confirmed participations; line 97 reads member_camp_years only for a legacy shelter, which has no event, by that shelter's own year.",
    "apps/portal/src/app/admin/export/export-scope.ts":
      "Line 35 (tasks) is eq(tasks.eventId) for an event and year plus isNull(tasks.eventId) otherwise. Lines 40 and 44 filter vendors and inventory_items, which have no event_id, by the scope's year.",
    "apps/portal/src/app/admin/logistics/logistics-data.ts":
      "loadLogisticsData reads loadEventLogistics for an event scope; line 194 counts member_camp_years (no event_id) in loadAnnualLogistics.",
    "apps/portal/src/app/api/member/shifts/route.ts":
      "loadAttendance reads the event participation when scope.kind is event; line 43 reads the member_camp_years travel window only on the annual scope.",
  }),
  ...under("no-event-id-table", {
    "packages/db/src/queries/tickets.ts":
      "listTickets (line 27) and listAdminTicketRows (line 52) read member_camp_years, which has no event_id, and require the year. The v1 ticket routes resolve the scope (the configured year when no param is sent) and read listEventTicketRows for an event.",
    "packages/db/src/queries/vehicle-passes.ts":
      "listVehiclePasses (line 35) reads member_camp_years, which has no event_id, and requires the year. The v1 vehicle-pass routes resolve the scope (the configured year when no param is sent) and read listEventTicketRows for an event.",
    "packages/portal-data/src/members/bikes.ts":
      "resolveYear (line 41) only checks that the actor's year exists in camp_years, which has no event_id. An event rental takes eventScopeOf, and an annual reservation for a year that has become an event is refused (YEAR_MOVED_TO_EVENT).",
  }),
  ...under("camp-year-rollup", {
    "packages/db/src/queries/camp-years.ts":
      "listCampYearsWithCounts: dateCount is the year's annual dates (line 52, isNull(event_id)) plus the dates of every event getEventYearPlacements places in the year, each once; memberCount (line 46) is member_camp_years, which has no event_id. getExportPreviewCounts is the annual preview (line 88, member_camp_years); the v1 bookkeeping route reads getEventExportPreviewCounts for an event.",
  }),
  ...under("mirror-writer", {
    "packages/portal-data/src/members/onboarding-update.ts":
      "Participation fields are written through writeParticipation with { eventId } when the request names an event (the v1 route resolves it), else { year }; line 94 only checks that the year exists in camp_years (no event_id).",
    "packages/portal-data/src/members/self-profile.ts":
      "The self-profile year path (#2366) reads and writes the annual member_camp_years row behind the mirror: lines 346 and 468 check the year in camp_years, line 357 reads the member's row. Lines 126, 373 and 494 are the attendance-history 'no future year' bound, and lines 14 and 386 read attendance history. This path depends on the annual mirror and must move to the event path when the mirror is retired (playa-0i3qp.11.5.20).",
  }),
  ...under("camp-year-lifecycle", {
    "packages/portal-data/src/dates/link-year-dates.ts":
      "linkYearDates moves a year's event-less important_dates onto the year's sole event as part of the camp-year lifecycle.",
  }),
  ...under("sole-mapped-legacy-year", {
    "packages/db/src/queries/admin-teams.ts":
      "adminTeamScopeCondition is the one admin-team scope rule (playa-0i3qp.11.2.66): the event arm is eventOrSoleMappedYearRows(teams), the event's teams plus the year's event-less teams only when the event is the year's sole mapping (playa-0i3qp.11.101); `event_id is null and year = Y` is the annual arm.",
    "packages/db/src/queries/important-dates-scope.ts":
      "the event arm is eventOrSoleMappedYearRows(important_dates): the event's dates, plus the year's event-less dates only for the year's sole mapping.",
    "packages/db/src/queries/meeting-scope.ts":
      "the event arm is eventOrSoleMappedYearRows(meetings): the event's meetings, plus the year's event-less meetings only for the year's sole mapping.",
    "packages/portal-data/src/members/bike-rental-scope.ts":
      "the event arm is eventOrSoleMappedYearRows(bike_rentals): the event's rentals, plus the year's event-less rentals only for the year's sole mapping.",
    "packages/portal-data/src/sheetdb/unified-export-event.ts":
      "shelters, shifts and menu items take the year's event-less rows through eventOrSoleMappedYearRows, so only the year's sole mapping exports them.",
    "packages/portal-data/src/sheetdb/unified-export-event.test.ts":
      "asserts the export's legacy year rows are guarded by the sole-mapping check (lcy_other).",
    "packages/portal-data/src/participation/member-bike-interest.ts":
      "the event read falls back to the member's member_camp_years bike answer only when soleMappedEventSql holds for the event and year.",
    "packages/portal-data/src/participation/member-bike-interest.test.ts":
      "asserts the annual bike-answer fallback is joined only through the sole-mapping check.",
    "packages/portal-data/src/queries/bike-interest-admin-event.ts":
      "the admin event bike-interest list falls back to the year's member_camp_years answers only when soleMappedEventSql holds.",
    "packages/portal-data/src/dustjunkie/interest.ts":
      "listBikeInterestForEvent falls back to member_camp_years only for the year's sole mapping; listBikeInterestForYear is the annual path.",
    "packages/portal-data/src/dustjunkie/interest.test.ts":
      "asserts the event list joins the annual answers only through the sole-mapping check, and the annual list reads by year.",
  }),
  ...under("reusable-document", {
    "packages/db/src/queries/event-scope-rows.ts":
      "line 16: eventOrSharedYearRows is the shared document predicate, the event's documents plus the year's event-less ones; each caller signs per event. event_id NULL also covers rows pending classification (migration 20261029214053).",
    "packages/db/src/queries/documents.ts":
      "line 57: an event's document list is eventOrSharedYearRows, its own documents plus the year's reusable event-less ones; line 60 is the annual path (event_id IS NULL). Signature reads are per event (playa-0i3qp.11.49).",
    "packages/portal-data/src/documents/admin.ts":
      "memberDocumentPage line 390 lists the event's documents plus the year's event-less ones for a selected event; line 382 takes that event's signatures (or legacy unattributed ones), so each event is signed separately, the same rule as the member side.",
    "packages/portal-data/src/documents/member-document-scope.ts":
      "line 30: memberDocumentScope uses eventOrSharedYearRows, so the year's event-less documents are reusable for every event and signed per event (playa-0i3qp.11.101 R1).",
  }),
  ...under("main-event-carry", {
    "packages/portal-data/src/participation/member-profile-read.ts":
      "the main-event read merges the annual member_camp_years row into event fields (withCarriedAnnualValues), and returns it as the event values when no participation exists; mainEventYear gates it on the event being the year's single mapping.",
    "packages/portal-data/src/participation/member-profile-read.test.ts":
      "tests withCarriedAnnualValues: which of the annual and event values the main-event read shows.",
    "packages/portal-data/src/applications/approval-participation.ts":
      "an annual application writes the annual row, which the writer mirrors onto the year's main event; for the main event the written values include the annual ones the writer carries.",
    "packages/portal-data/src/applications/approval-participation.test.ts":
      "asserts an annual approval keeps the main event's ticket and a ticket answer carried from the annual row.",
    "packages/portal-data/src/applications/approval-participation.integration.test.ts":
      "seeds member_camp_years and asserts the writer's annual mirror and the annual answers carried onto the main event.",
    "apps/portal/src/app/member/profile/load-profile.ts":
      "the member profile reads the main event's participation through member-profile-read, which carries the annual values.",
    "apps/portal/src/lib/scope-participation.ts":
      "a main-event scope reads participation with the carried annual values (member-profile-read); other events read the event row only.",
  }),
  ...under("no-event-id-table", {
    "apps/portal/src/app/admin/vendors/page.tsx":
      "vendors has no event_id: the vendor roster is the year's shared directory, and quotes and payments are filtered by event.",
    "apps/portal/src/app/admin/vendors/[id]/page.tsx":
      "vendors has no event_id: the vendor is a row of the year's shared directory; its quotes and payments are filtered by event.",
  }),
  ...under("year-shared-message", {
    "packages/portal-data/src/email/broadcast-scope.ts":
      "broadcastScopeCondition lists an event's own broadcasts plus the year's unscoped ones (doc comment lines 7-9); another event's broadcasts never match.",
  }),
  ...under("annual-scope-branch", {
    "packages/db/src/queries/bikes.ts":
      "assignBike and registerBikeInterest write event-less rentals for the annual scope only; the API routes an event scope to assignEventBike and the event interest writer. listAdminBikeRentals takes its scope from bike-rental-scope.",
    "packages/db/src/queries/bikes.test.ts":
      "asserts the annual writers record the legacy camp year and lock the reserved rental first, and that an event rental takes the scope's year label.",
  }),
];

export const REVIEWED_EXCEPTIONS: ReadonlyMap<string, string> = new Map(
  REVIEWED_EXCEPTION_ENTRIES.map((entry) => [entry.path, `${EXCEPTION_RULES[entry.rule]}. ${entry.reason}`] as const),
);
