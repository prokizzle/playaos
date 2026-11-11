/**
 * Path-prefix ownership for scripts/canonical-event-consumer-inventory.ts. The longest matching
 * prefix wins. Every prefix ends at a delimiter: a file prefix with "." (the file and its tests,
 * e.g. `tasks.` for tasks.ts and tasks.test.ts), a folder prefix with "/". So `tasks.` never
 * captures a sibling such as tasks-old.ts. Owners are the Beads issues that cut each consumer over: `.11.2.*` portal,
 * `.11.3.*` REST/SDK/embed/MCP, `.11.4.*` jobs and integrations, `.11.5.*` legacy writers and
 * the residual hard cases. A source candidate with no matching prefix and no other disposition
 * is unclassified and fails `--check`.
 */
export interface OwnerRule {
  prefix: string;
  owner: string;
  reason: string;
}

function group(owner: string, reason: string, prefixes: readonly string[]): OwnerRule[] {
  return prefixes.map((prefix) => ({ prefix, owner, reason }));
}

export const OWNER_RULES: readonly OwnerRule[] = [
  // Real annual readers found at inventory close (playa-0i3qp.11.5.11).
  ...group("playa-0i3qp.11.3.21", "Monarch export drops its server-clock default start date", [
    "apps/portal/src/app/admin/payments/actions.",
  ]),
  ...group("playa-0i3qp.11.4.20", "native companion camp year and dashboard/profile queries drop the device clock", [
    "apps/wafflecamp-mobile/lib/camp-year.",
    "apps/wafflecamp-mobile/lib/queries/dashboard.",
    "apps/wafflecamp-mobile/lib/queries/profiles.",
    "apps/wafflecamp-mobile/types/application.",
  ]),
  ...group("playa-0i3qp.11.2.64", "member bike rental route reads and writes the request's event", [
    "apps/portal/src/app/api/member/bikes/route.",
  ]),
  ...group("playa-0i3qp.11.4.21", "bike-interest nudge gates on the event's shelters and documents", [
    "packages/portal-data/src/members/admin-bike-notifications.",
  ]),
  ...group("playa-0i3qp.11.2.69", "the member list's event columns stop copying annual camp-year fields", [
    // getMemberListEnrichment replaces only attendance on the event branch; shelterWizardDone and
    // the other camp-year fields still come from member_camp_years.
    "packages/db/src/queries/profiles.",
  ]),
  ...group("playa-0i3qp.11.2.68", "past events' resource documents list as past", [
    // memberPastResourceScope reads `year < scope.year` with event_id NULL on the event path too,
    // so a past event's resources (event_id set) never list as past.
    "apps/portal/src/lib/member-document-scope.",
  ]),
  ...group("playa-0i3qp.11.3.23", "the bookkeeping year export includes event dues lines, whose year is NULL", [
    "apps/portal/src/app/admin/bookkeeping/export-actions.",
  ]),

  ...group("playa-0i3qp.11.2.66", "admin team names read the event's teams, not every team of the year", [
    "packages/db/src/queries/admin-teams.",
    "apps/portal/src/app/api/member/directory/route.",
    "apps/portal/src/app/api/member/profile/route-scope.",
    "apps/portal/src/app/api/member/profile/route.",
    "packages/portal-data/src/gates/server.",
  ]),
  ...group("playa-0i3qp.11.100", "annual year filters exclude event-owned rows (isNull(event_id))", [
    "packages/db/src/queries/tasks.",
    "packages/db/src/queries/budget.",
    "apps/portal/src/app/api/member/dashboard/route.",
    "packages/portal-data/src/applications/workflow-options.",
    // Annual arms that filter an event_id table by year alone (#2465 audit). Today a request
    // reaches them only when its year has no event, so they are correct only by how rows are
    // written; each needs isNull(event_id) on that arm.
    "packages/db/src/queries/dashboard.",
    "packages/db/src/queries/logistics.",
    "packages/db/src/queries/kitchen.",
    "packages/db/src/queries/onboarding-custom-items.",
    "packages/db/src/queries/onboarding.",
    "packages/db/src/queries/payments.",
    "packages/db/src/queries/shelters.",
    "packages/portal-data/src/queries/bike-interest-admin.",
    "packages/portal-data/src/queries/event-phase.",
    "packages/portal-data/src/meetings/notifications.",
    "packages/portal-data/src/members/bikes.",
    "packages/portal-data/src/members/bootstrap.",
    "packages/portal-data/src/members/mobile-dashboard.",
    "packages/portal-data/src/payments/admin-pages.",
    "packages/portal-data/src/sheetdb/unified-export.",
    "apps/portal/src/app/admin/export/export-scope.",
    "apps/portal/src/app/admin/logistics/logistics-data.",
    "apps/portal/src/app/api/member/shifts/route.",
    // The annual preview counts filter menu_items and shelters by year without isNull(event_id).
    "packages/db/src/queries/camp-years.",
    // shiftScopeCondition filters by year alone when neither eventId nor annualOnly is given, and
    // the v1 shifts export passes exactly that shape.
    "packages/db/src/queries/shifts.",
    "services/api/src/routes/v1/export.",
    // Reviewed-exception audit (#2465 round 5): year-only arms that an event year can reach.
    // listTickets / listVehiclePasses filter by year only when the caller passes one; the API
    // ticket and vehicle-pass routes pass neither year nor eventId.
    "packages/db/src/queries/tickets.",
    "packages/db/src/queries/vehicle-passes.",
    // selectPaymentHistory's annual arm has no event or year filter.
    "packages/portal-data/src/payments/member-page.",
    // The only caller (services/api member-onboarding) never passes eventId, so an event year
    // writes the year scope.
    "packages/portal-data/src/members/onboarding-update.",
    // GET and PATCH in services/api member-self-profile take the year path even when the year
    // resolves to an event.
    "packages/portal-data/src/members/self-profile.",
    // The annual arm reads duesSummary by year; that view joins fee_tiers and dues_payments on
    // year with no event_id IS NULL, so event-owned tiers and lines are counted.
    "apps/portal/src/app/admin/dashboard/dashboard-queries.",
    // The legacy-shelter path reads and writes member_camp_years by year with no check that the
    // year has no event.
    "packages/portal-data/src/shelters/social.",
  ]),
  ...group("playa-0i3qp.11.2.62", "the admin readiness report reads the event's documents, teams and shelters", [
    "packages/portal-data/src/gates/bulk.",
  ]),
  ...group("playa-0i3qp.11.99", "annual dues paid flags exclude event-attributed dues lines", [
    "packages/db/src/queries/dues-paid-flags.",
  ]),
  ...group("playa-0i3qp.11.101", "event views stop reading the year's unscoped rows for every event of the year", [
    "packages/db/src/queries/event-scope-rows.",
    "packages/db/src/queries/documents.",
    "packages/portal-data/src/scheduling/calendar-feed.",
    "packages/portal-data/src/queries/bike-interest-admin-event.",
    // memberDocumentPage includes the year's event-less documents for any selected event.
    "packages/portal-data/src/documents/admin.",
    // Reviewed-exception audit (#2465 round 5): event arms that also return the year's
    // event-less rows. The legacy_camp_year_details source_year provenance (ADR-128) narrows
    // them, but the rows are still event-less.
    "apps/portal/src/app/admin/settings/teams/teams-scope.",
    "packages/db/src/queries/important-dates-scope.",
    "packages/db/src/queries/meeting-scope.",
    "packages/portal-data/src/members/bike-rental-scope.",
    "packages/db/src/queries/bikes.",
    "packages/portal-data/src/documents/member-document-scope.",
    "packages/portal-data/src/email/broadcast-scope.",
    // vendors has no event_id: the event path lists the year's whole vendor roster.
    "apps/portal/src/app/admin/vendors/page.",
    "apps/portal/src/app/admin/vendors/[id]/page.",
    // The main-event read merges the annual member_camp_years row into event fields
    // (withCarriedAnnualValues), and returns it as the event values when no participation exists.
    "packages/portal-data/src/participation/member-profile-read.",
    "packages/portal-data/src/applications/approval-participation.",
    "apps/portal/src/app/member/profile/load-profile.",
    "apps/portal/src/lib/scope-participation.",
    "packages/portal-data/src/dustjunkie/interest.",
    // Main-event fallbacks that never check the selected event is the year's sole mapping: when
    // two events map to one year, both read the annual rows.
    "packages/portal-data/src/sheetdb/unified-export-event.",
    "packages/portal-data/src/participation/member-bike-interest.",
  ]),
  ...group("playa-0i3qp.11.102", "summer camp RSVPs move off the year-keyed summer_camp_events table", [
    "packages/portal-data/src/summer-camp/rsvp.",
  ]),
  ...group(
    "playa-0i3qp.11.5.9",
    "upsertCampYear annual participation writer retires behind the shared event-participation writer",
    ["packages/portal-data/src/queries/camp-years."],
  ),
  ...group("playa-0i3qp.11.5.16", "imported camp years open as drafts and complete to their source status", [
    "packages/portal-data/src/settings/camp-year-import.",
  ]),
  ...group("playa-0i3qp.11.5.16", "platform importer writes member camp years through the participation writer", [
    "apps/platform/src/lib/migration-camp-year-steps.",
    "apps/platform/src/lib/migration-camp-years.",
    "apps/platform/src/lib/migration-runner-camp-years.",
    "packages/portal-data/src/participation/import-camp-years-errors.",
    "packages/portal-data/src/participation/import-camp-years.",
  ]),
  ...group("playa-0i3qp.11.5.8", "active-year helpers retire as operational read authority", [
    "packages/portal-data/src/settings/camp-year-lifecycle-reads.",
  ]),
  ...group("playa-0i3qp.11.5.2", "shared event-participation writer with annual compatibility mirror", [
    "packages/portal-data/src/participation/",
  ]),
  ...group(
    "playa-0i3qp.11.5.4",
    "member profile, onboarding and group writers move to the shared participation writer",
    ["packages/portal-data/src/members/"],
  ),
  ...group("playa-0i3qp.11.5.3", "membership-lifecycle writers move to the shared participation writer", [
    "packages/portal-data/src/applications/",
  ]),
  ...group("playa-0i3qp.11.5.5", "shelter wizard and owner-shelter writers move to the shared participation writer", [
    "packages/portal-data/src/shelters/",
  ]),
  ...group("playa-0i3qp.11.4.9", "portal-data settings reads drop active-year defaults", [
    "packages/portal-data/src/settings/",
  ]),
  ...group("playa-0i3qp.11.4.8", "gates readiness and waiver vars take explicit event scope", [
    "packages/portal-data/src/gates.",
    "packages/portal-data/src/gates/",
  ]),
  ...group("playa-0i3qp.11.4.8", "onboarding progress takes explicit event scope", [
    "packages/portal-data/src/onboarding/",
  ]),
  ...group("playa-0i3qp.11.4.11", "scholarship scope resolves through the ADR-132 event resolver", [
    "packages/portal-data/src/scholarships/",
  ]),
  ...group("playa-0i3qp.11.4.13", "event-scoped email contact properties, segments and templates", [
    "packages/portal-data/src/email/",
  ]),
  ...group("playa-0i3qp.11.4.10", "event-scoped push audience and logistics notifications", [
    "packages/portal-data/src/notifications/",
  ]),
  ...group("playa-0i3qp.11.4.12", "Givebutter campaign, discount and dues attribution follow the event", [
    "packages/portal-data/src/givebutter/",
  ]),
  ...group("playa-0i3qp.11.4.6", "Crowded payments attribute to the payment's event", [
    "packages/portal-data/src/crowded/",
    "apps/portal/src/app/api/webhooks/crowded/",
  ]),
  ...group(
    "playa-0i3qp.11.5",
    "shared schema, views and query layer; annual compatibility retires with the legacy writers",
    ["packages/db/"],
  ),
  ...group("playa-0i3qp.11.5", "shared domain layer; remaining annual readers and writers close with the inventory", [
    "packages/portal-data/",
  ]),
  ...group("playa-0i3qp.11.2.10", "admin shifts page and Server Actions read the selected event", [
    "apps/portal/src/app/admin/shifts/",
  ]),
  ...group("playa-0i3qp.11.2.9", "admin tickets and vehicle passes read the selected event", [
    "apps/portal/src/app/admin/tickets/",
    "apps/portal/src/app/admin/vehicle-passes/",
  ]),
  ...group("playa-0i3qp.11.2.8", "admin headcount, roster and logistics read the selected event", [
    "apps/portal/src/app/admin/headcounts/",
    "apps/portal/src/app/admin/logistics/",
    "apps/portal/src/app/admin/roster/",
  ]),
  ...group("playa-0i3qp.11.2.8", "admin reports read the selected event", ["apps/portal/src/app/admin/reports/"]),
  ...group("playa-0i3qp.11.2.11", "admin tasks, meetings, calendar and important dates read the selected event", [
    "apps/portal/src/app/admin/tasks/",
    "apps/portal/src/app/admin/meetings/",
    "apps/portal/src/app/admin/important-dates/",
    "apps/portal/src/app/admin/calendar/",
  ]),
  ...group(
    "playa-0i3qp.11.3.8",
    "bookkeeping summary becomes event-aware; annual years/close/rollover stay ADR-132 exceptions",
    ["apps/portal/src/app/admin/bookkeeping/"],
  ),
  ...group("playa-0i3qp.11.2.12", "admin shelters and SAP read the selected event", [
    "apps/portal/src/app/admin/shelters/",
    "apps/portal/src/app/admin/sap/",
  ]),
  ...group("playa-0i3qp.11.2.13", "admin bikes and packing list read the selected event", [
    "apps/portal/src/app/admin/bikes/",
    "apps/portal/src/app/admin/packing-list/",
  ]),
  ...group("playa-0i3qp.11.2.14", "admin budget and vendors read the selected event", [
    "apps/portal/src/app/admin/budget/",
    "apps/portal/src/app/admin/vendors/",
  ]),
  ...group("playa-0i3qp.11.2.15", "admin kitchen and shopping read the selected event", [
    "apps/portal/src/app/admin/kitchen/",
    "apps/portal/src/app/admin/shopping/",
  ]),
  ...group("playa-0i3qp.11.2.18", "admin settings dates and teams read the selected event", [
    "apps/portal/src/app/admin/settings/dates/",
    "apps/portal/src/app/admin/settings/teams/",
  ]),
  ...group(
    "playa-0i3qp.11.2.17",
    "admin dues definitions (fees, discounts, add-ons, commitments) read the selected event",
    ["apps/portal/src/app/admin/settings/"],
  ),
  ...group("playa-0i3qp.11.2.19", "admin scholarships, dues and payments read the selected event", [
    "apps/portal/src/app/admin/scholarships/",
    "apps/portal/src/app/admin/dues/",
  ]),
  ...group("playa-0i3qp.11.3.16", "admin payment Server Actions and reads become event-aware", [
    "apps/portal/src/app/admin/payments/",
  ]),
  ...group(
    "playa-0i3qp.11.2.20",
    "admin member approval writes event participation, not clock-year member_camp_years",
    ["apps/portal/src/app/admin/members/"],
  ),
  ...group(
    "playa-0i3qp.11.2.20",
    "admin application approval writes event participation, not clock-year member_camp_years",
    ["apps/portal/src/app/admin/applications/"],
  ),
  ...group("playa-0i3qp.11.2.16", "admin dashboard, export, email and contacts read the selected event", [
    "apps/portal/src/app/admin/",
  ]),
  ...group("playa-0i3qp.11.2.25", "member operational API routes accept eventId", ["apps/portal/src/app/api/member/"]),
  ...group("playa-0i3qp.11.2.24", "member onboarding API routes accept eventId", [
    "apps/portal/src/app/api/member/onboarding-routes-scope.",
    "apps/portal/src/app/api/member/gates/",
    "apps/portal/src/app/api/member/dashboard/",
    "apps/portal/src/app/api/member/documents/",
    "apps/portal/src/app/api/member/profile/",
    "apps/portal/src/app/api/member/application/",
  ]),
  ...group("playa-0i3qp.11.2.22", "member bikes, packing, group and meetings pages use event scope", [
    "apps/portal/src/app/member/bikes/",
    "apps/portal/src/app/member/packing/",
    "apps/portal/src/app/member/group/",
    "apps/portal/src/app/member/meetings/",
    "packages/portal-data/src/queries/member-groups-admin.",
    "packages/portal-data/src/queries/member-groups-dashboard.",
    "packages/portal-data/src/queries/member-groups-edit.",
    "packages/portal-data/src/queries/member-groups-ingest.",
    "packages/portal-data/src/queries/member-groups-lifecycle.",
  ]),
  ...group("playa-0i3qp.11.2.23", "member dashboard, profile and documents drop active-year and clock fallbacks", [
    "apps/portal/src/app/member/dashboard/",
    "apps/portal/src/app/member/profile/",
    "apps/portal/src/app/member/documents/",
  ]),
  ...group("playa-0i3qp.11.2.21", "member clock-year pages use event scope", ["apps/portal/src/app/member/"]),
  ...group("playa-0i3qp.11.4.6", "Givebutter refunds and payments attribute to the payment's event", [
    "apps/portal/src/app/api/webhooks/givebutter/",
  ]),
  ...group("playa-0i3qp.11.2", "portal API routes follow the camp route cutover", ["apps/portal/src/app/api/"]),
  ...group("playa-0i3qp.11.2.7", "portal request event scope resolver", [
    "apps/portal/src/middleware-cache-headers.",
    "apps/portal/src/middleware.",
  ]),
  ...group("playa-0i3qp.11.2.7", "portal request event scope resolver and shared portal helpers", [
    "apps/portal/src/lib/",
  ]),
  ...group("playa-0i3qp.11.2", "portal route and onboarding cutover to explicit event context", ["apps/portal/"]),
  ...group("playa-0i3qp.11.2", "portal UI components follow their route's event cutover", ["packages/portal-ui/"]),
  ...group("playa-0i3qp.11.2", "portal event context authorization", ["packages/portal-auth/"]),
  ...group("playa-0i3qp.11.2", "platform org creation, defaults and migration import follow the camp route cutover", [
    "apps/platform/",
  ]),
  ...group("playa-0i3qp.11.3.5", "event-aware shifts and schedule (v1)", [
    "services/api/src/routes/v1/shift-member-mobile.",
    "services/api/src/routes/v1/shift-member-view.",
    "services/api/src/routes/v1/shift-operations.",
    "services/api/src/routes/v1/shift-planner.",
    "services/api/src/routes/v1/shift-workflow.",
    "services/api/src/routes/v1/shifts.",
  ]),
  ...group("playa-0i3qp.11.3.11", "event-aware documents, meetings, dates, vendors, email and scheduling feed (v1)", [
    "services/api/src/routes/v1/scheduling-admin.",
    "services/api/src/routes/v1/scheduling-feed.",
    "services/api/src/routes/v1/scheduling.",
    "services/api/src/routes/v1/documents-management.",
    "services/api/src/routes/v1/documents.",
    "services/api/src/routes/v1/meetings.",
    "services/api/src/routes/v1/important-dates-admin.",
    "services/api/src/routes/v1/important-dates.",
    "services/api/src/routes/v1/vendors.",
    "services/api/src/routes/v1/emails-admin.",
    "services/api/src/routes/v1/emails.",
    "services/api/src/routes/v1/public-booking.",
  ]),
  ...group("playa-0i3qp.11.3.4", "event-aware dues and payments writes plus ADR-129 config surfaces (v1)", [
    "services/api/src/routes/v1/dues.",
    "services/api/src/routes/v1/payments-admin.",
    "services/api/src/routes/v1/payments.",
    "services/api/src/routes/v1/member-payments.",
    "services/api/src/routes/v1/scholarships-admin.",
    "services/api/src/routes/v1/scholarships.",
    "services/api/src/routes/v1/givebutter-catalog-admin.",
    "services/api/src/routes/v1/givebutter-widgets-admin.",
    "services/api/src/routes/v1/givebutter.",
    "services/api/src/routes/v1/camp-settings-admin.",
  ]),
  ...group("playa-0i3qp.11.3.9", "event-keyed SAP and shelters (v1)", [
    "services/api/src/routes/v1/sap.",
    "services/api/src/routes/v1/shelter-payer-requests.",
    "services/api/src/routes/v1/shelter-self.",
    "services/api/src/routes/v1/shelter-social.",
    "services/api/src/routes/v1/shelters-admin-operations.",
    "services/api/src/routes/v1/shelters.",
  ]),
  ...group("playa-0i3qp.11.3.10", "event-keyed bikes and camp packing (v1)", [
    "services/api/src/routes/v1/bike-interest-admin.",
    "services/api/src/routes/v1/bike-rentals.",
    "services/api/src/routes/v1/bikes.",
    "services/api/src/routes/v1/member-bikes.",
    "services/api/src/routes/v1/packing-organizer.",
    "services/api/src/routes/v1/packing.",
  ]),
  ...group("playa-0i3qp.11.3.6", "event-aware member self surfaces and attending list (v1)", [
    "services/api/src/routes/v1/member-bikes.",
    "services/api/src/routes/v1/member-bootstrap.",
    "services/api/src/routes/v1/member-directory-options.",
    "services/api/src/routes/v1/member-mobile-dashboard.",
    "services/api/src/routes/v1/member-onboarding.",
    "services/api/src/routes/v1/member-payments.",
    "services/api/src/routes/v1/member-presenter.",
    "services/api/src/routes/v1/member-push-preferences.",
    "services/api/src/routes/v1/member-self-profile.",
    "services/api/src/routes/v1/members-admin-operations.",
    "services/api/src/routes/v1/members-schemas.",
    "services/api/src/routes/v1/members.",
  ]),
  ...group("playa-0i3qp.11.3.7", "event-aware applications, admin member ops, tickets and vehicle passes (v1)", [
    "services/api/src/routes/v1/application-messaging.",
    "services/api/src/routes/v1/application-presenter.",
    "services/api/src/routes/v1/applications-admin.",
    "services/api/src/routes/v1/applications-routes.",
    "services/api/src/routes/v1/applications-schemas.",
    "services/api/src/routes/v1/applications.",
    "services/api/src/routes/v1/accounts-admin.",
    "services/api/src/routes/v1/tickets.",
    "services/api/src/routes/v1/vehicle-passes.",
  ]),
  ...group("playa-0i3qp.11.3.8", "event-aware logistics, reports, bookkeeping summary and sheet sync (v1)", [
    "services/api/src/routes/v1/logistics.",
    "services/api/src/routes/v1/reports.",
    "services/api/src/routes/v1/bookkeeping-admin.",
    "services/api/src/routes/v1/bookkeeping.",
    "services/api/src/routes/v1/sheetdb.",
    "services/api/src/routes/v1/export.",
  ]),
  ...group("playa-0i3qp.11.3.12", "event-aware embed routes", ["services/api/src/routes/embed/"]),
  ...group("playa-0i3qp.11.3", "published REST contract accepts eventId under ADR-132", ["services/api/"]),
  ...group("playa-0i3qp.11.3.14", "typed client releases event-aware contracts", ["packages/api-client/"]),
  ...group("playa-0i3qp.11.10", "SDK dues widgets for same-year events", ["packages/sdk/"]),
  ...group("playa-0i3qp.11.3.14", "React bindings release event-aware contracts", ["packages/react/"]),
  ...group("playa-0i3qp.11.3.12", "embed custom elements take an event-id attribute", ["packages/embed-sdk/"]),
  ...group("playa-0i3qp.11.3.13", "event-aware MCP tools", ["packages/mcp/"]),
  ...group("playa-0i3qp.11.3", "camp website consumes the published event-aware contracts", [
    "apps/brc-pickleball-club/",
  ]),
  ...group("playa-0i3qp.11.4.7", "native companion types and offline queue carry versioned event context", [
    "apps/wafflecamp-mobile/",
  ]),
  ...group("playa-0i3qp.11.4", "queued job payloads carry event identity", ["packages/queue/"]),
  ...group("playa-0i3qp.11.4", "shared infra, cache and realtime become event-aware", ["packages/portal-infra/"]),
  ...group("playa-0i3qp.11.4", "queue consumers and scheduled jobs carry event identity", ["supabase/functions/"]),
  ...group("playa-0i3qp.11.4", "AI service jobs carry event context", ["services/ai/"]),
  ...group("playa-0i3qp.11.5", "shared constants and helpers reviewed at inventory close", ["packages/shared/"]),
  ...group("playa-0i3qp.11.5", "kit component copy/types reviewed at inventory close", [
    "packages/ui-default/",
    "packages/ui-kit/",
    "packages/ui/",
  ]),
  ...group("playa-0i3qp.11.5", "root marketing/public site; operational assumptions reviewed at inventory close", [
    "src/",
  ]),
  ...group("playa-0i3qp.11.5", "repo scripts reviewed at inventory close", ["scripts/"]),
  ...group("playa-0i3qp.11.5", "nightly E2E fixtures follow their routes' cutover", ["e2e/"]),
];
