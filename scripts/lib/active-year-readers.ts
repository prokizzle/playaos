/**
 * Files reading the org's "active" / "planning" camp year. Every entry is either an annual-only
 * surface or a configured-year default (requireConfiguredCampYear and its wrappers), and says why.
 * A non-annual reader is a gap to cut over to getRequestEventContext (portal) or resolveEventScope
 * (portal-data org/event-scope), not a new entry here.
 *
 * One list, two readers (playa-0i3qp.11.5.11):
 * - src/__tests__/legacy-camp-year-authority.test.ts enforces it as the ACTIVE_YEAR_READERS ratchet;
 * - scripts/canonical-event-consumer-inventory.ts classifies each entry as a reviewed exception
 *   whose reason is the entry's reason here.
 */
export interface ActiveYearReader {
  readonly path: string;
  readonly reason: string;
}

function readers(reason: string, paths: readonly string[]): ActiveYearReader[] {
  return paths.map((path) => ({ path, reason }));
}

const ANNUAL_LEDGER =
  "annual-only: the legacy annual ledger/view covers only the active year (ADR-132 annual fallback); goes away with the ledger.";

const API_CONFIGURED_YEAR =
  "services/api's configured-year default: configuredCampYear / requireConfiguredCampYear and the resolvers over them. Every route below imports one, so an unscoped request reads the configured camp year (ADR-132 annual fallback); a request's eventId or year wins.";

const APPLICANT_FORM =
  "New (playa-0i3qp.11.5.17): the application form's reads take resolveApplicantReadScope, the configured camp year narrowed by an optional event_id, resolved as the submit resolves it. Never the clock.";

export const ACTIVE_YEAR_READERS: readonly ActiveYearReader[] = [
  ...readers(
    "Camp-year lifecycle UI: the bookkeeping dashboard and year setup manage the camp_years rows themselves (active, planning, first-year bootstrap), so they read the lifecycle state directly.",
    ["apps/portal/src/app/admin/bookkeeping/page.tsx", "apps/portal/src/app/admin/bookkeeping/setup/page.tsx"],
  ),
  ...readers(
    `${ANNUAL_LEDGER} Surface: the dues page's no-active-year banner, which offers the planning year when one exists.`,
    ["apps/portal/src/app/admin/dues/page.tsx"],
  ),
  ...readers(
    "New (playa-0i3qp.11.5.17): the member application route pins its scope to the portal's configured camp year (configuredCampYear), narrowed by an optional event_id, as the embed applicant scope does. Never the clock.",
    ["apps/portal/src/app/api/member/application/route.ts"],
  ),
  ...readers(
    "The portal's configured-year default (configuredCampYear): getRequestEventScope's no-selection input, never the server clock (ADR-132).",
    ["apps/portal/src/lib/request-event-scope.ts"],
  ),
  ...readers(`${ANNUAL_LEDGER} Surface: the annual dues status tool.`, [
    "packages/mcp/src/tools/annual-dues-status.ts",
  ]),
  ...readers("The MCP's configured-year default (configuredCampYear), the requireConfiguredCampYear twin.", [
    "packages/mcp/src/tools/event-scope.ts",
  ]),
  ...readers("The MCP read tools' configured-year default for an unscoped call (configuredCampYear).", [
    "packages/mcp/src/tools/read.ts",
  ]),
  ...readers(
    "New (playa-0i3qp.11.5.17): an unscoped MCP dues write (the checkout link) takes resolveActiveDuesScope, the configured camp year's event or annual year, so the balance and the link read one ledger. A sent eventId or year wins.",
    ["packages/mcp/src/tools/write.ts"],
  ),
  ...readers(
    `${ANNUAL_LEDGER} Surface: the email composer's duesKnown check (member_dues_status). It also counts the summer-camp audience from confirmed summer_camp_rsvps joined to the year-keyed summer_camp_events; that read goes when playa-0i3qp.11.102 moves summer camp off the year-keyed table.`,
    ["packages/portal-data/src/email/admin-recipients.ts"],
  ),
  ...readers(
    "Annual-only guard (playa-0i3qp.11.123): Resend contact setup and sync refuse an annual year other than the configured camp year (currentAnnualContactYear), because annual segments and contact properties are not year-scoped and another year would overwrite the current audience. It compares the scope it is given and never picks the year; an event scope has its own segments and is not limited.",
    ["packages/portal-data/src/email/contact-sync-admin.ts"],
  ),
  ...readers(
    `${ANNUAL_LEDGER} Surface: an annual payment reminder links to /member/pay-dues, which reads the active year.`,
    ["packages/portal-data/src/payments/admin.ts"],
  ),
  ...readers(
    `${ANNUAL_LEDGER} Surface: the profile lifecycle gate (lifecycleLedgers) promotes and demotes on the active year's ledgers.`,
    ["packages/portal-data/src/payments/dues-scope.ts"],
  ),
  ...readers(
    "New (playa-0i3qp.11.4.23): the Givebutter tier drift cron has no request scope, so it checks the configured camp year: every event of that year, or its annual tier when the year has no events. Never an implicit single-event scope.",
    ["services/api/src/jobs/givebutter-catalog.ts"],
  ),
  ...readers(API_CONFIGURED_YEAR, ["services/api/src/lib/event-scope.ts"]),
  ...readers(API_CONFIGURED_YEAR, ["services/api/src/routes/embed/admin/dues.ts"]),
  ...readers(
    "New (playa-0i3qp.11.3.20): the application form's commitments and waiver reads resolve their scope as the submit does. With no event_id the configured camp year is the default; never the clock.",
    ["services/api/src/routes/embed/applicant-scope.ts"],
  ),
  ...readers(API_CONFIGURED_YEAR, ["services/api/src/routes/embed/applications.ts"]),
  ...readers(APPLICANT_FORM, ["services/api/src/routes/embed/commitments.ts"]),
  ...readers(
    "New (playa-0i3qp.11.5.8): embed config has no event or year param; its dues widgets read the configured camp year (null-safe), the sanctioned services/api default, instead of portal-data's.",
    ["services/api/src/routes/embed/config.ts"],
  ),
  ...readers(
    "New (playa-0i3qp.11.73): the member directory now takes eventId/year and keeps the configured camp year only as its no-param default, like dues.ts below. It replaced three direct active-year reads with server-clock fallbacks in packages/db queries/profiles.ts that this ratchet did not see.",
    ["services/api/src/routes/embed/directory.ts"],
  ),
  ...readers(API_CONFIGURED_YEAR, ["services/api/src/routes/embed/dues.ts"]),
  ...readers(
    `${APPLICANT_FORM} The waiver is one event-less document serving every event of its year, each event keeping its own signatures.`,
    ["services/api/src/routes/embed/waivers.ts"],
  ),
  ...readers(
    "New, net −4 +1 (playa-0i3qp.11.5.3): the promote op moved off the active year in portal-data but keeps its no-scope default here for the unscoped wafflecamp caller. Drop once that caller sends a scope.",
    ["services/api/src/routes/v1/accounts-admin.ts"],
  ),
  ...readers(API_CONFIGURED_YEAR, [
    "services/api/src/routes/v1/admin-bikes.ts",
    "services/api/src/routes/v1/applications-admin.ts",
    "services/api/src/routes/v1/bike-interest-admin.ts",
    "services/api/src/routes/v1/bike-rentals.ts",
    "services/api/src/routes/v1/bikes.ts",
    "services/api/src/routes/v1/bookkeeping.ts",
    "services/api/src/routes/v1/camp-settings-admin.ts",
    "services/api/src/routes/v1/documents-management.ts",
    "services/api/src/routes/v1/documents.ts",
    "services/api/src/routes/v1/dues.ts",
    "services/api/src/routes/v1/emails-admin.ts",
    "services/api/src/routes/v1/givebutter-catalog-admin.ts",
    "services/api/src/routes/v1/givebutter-widgets-admin.ts",
    "services/api/src/routes/v1/important-dates-admin.ts",
    "services/api/src/routes/v1/logistics.ts",
    "services/api/src/routes/v1/meetings.ts",
  ]),
  ...readers(
    "New (playa-0i3qp.11.5.8, wrapper since #2471): an unscoped member fleet read or reserve resolves through resolveCallerYearedEventScope, so it defaults to the configured camp year (400 when none); the request's eventId or year wins.",
    ["services/api/src/routes/v1/member-bikes.ts"],
  ),
  ...readers(
    "New (playa-0i3qp.11.5.17): the member bootstrap and mobile dashboard self-reads take memberReadScope, so an unscoped read is the configured camp year's event or annual year; the request's eventId or year wins.",
    ["services/api/src/routes/v1/member-bootstrap.ts"],
  ),
  ...readers(API_CONFIGURED_YEAR, ["services/api/src/routes/v1/member-directory-options.ts"]),
  ...readers(
    "New (playa-0i3qp.11.5.17): the member bootstrap and mobile dashboard self-reads take memberReadScope, so an unscoped read is the configured camp year's event or annual year; the request's eventId or year wins.",
    ["services/api/src/routes/v1/member-mobile-dashboard.ts"],
  ),
  ...readers(
    "New (playa-0i3qp.11.5.8): an onboarding PATCH without a year writes the configured camp year; with none, yearly fields fail validation in portal-data. The request's year wins.",
    ["services/api/src/routes/v1/member-onboarding.ts"],
  ),
  ...readers(API_CONFIGURED_YEAR, ["services/api/src/routes/v1/member-payments.ts"]),
  ...readers(
    "New (playa-0i3qp.11.5.8): an unscoped self-profile GET/PATCH defaults to the configured camp year; null keeps the profile-only read and a 400 for camp fields. The request's year wins.",
    ["services/api/src/routes/v1/member-self-profile.ts"],
  ),
  ...readers(API_CONFIGURED_YEAR, [
    "services/api/src/routes/v1/members-admin-operations.ts",
    "services/api/src/routes/v1/members.ts",
    "services/api/src/routes/v1/onboarding.ts",
    "services/api/src/routes/v1/org.ts",
    "services/api/src/routes/v1/packing-organizer.ts",
    "services/api/src/routes/v1/packing.ts",
    "services/api/src/routes/v1/payments-admin.ts",
    "services/api/src/routes/v1/sap.ts",
    "services/api/src/routes/v1/scheduling-feed.ts",
    "services/api/src/routes/v1/scholarships-admin.ts",
    "services/api/src/routes/v1/scholarships.ts",
    "services/api/src/routes/v1/shared/event-ticket-fields.ts",
    "services/api/src/routes/v1/shared/member-read-scope.ts",
    "services/api/src/routes/v1/sheetdb.ts",
    "services/api/src/routes/v1/shelter-payer-requests.ts",
    "services/api/src/routes/v1/shelter-self.ts",
    "services/api/src/routes/v1/shelters-admin-operations.ts",
    "services/api/src/routes/v1/shelters.ts",
    "services/api/src/routes/v1/shift-member-mobile.ts",
    "services/api/src/routes/v1/shift-member-view.ts",
    "services/api/src/routes/v1/shift-operations.ts",
    "services/api/src/routes/v1/shift-planner.ts",
    "services/api/src/routes/v1/shift-workflow.ts",
    "services/api/src/routes/v1/shifts.ts",
    "services/api/src/routes/v1/tickets.ts",
    "services/api/src/routes/v1/vehicle-passes.ts",
  ]),
];

export const ACTIVE_YEAR_READER_PATHS: readonly string[] = ACTIVE_YEAR_READERS.map((reader) => reader.path);
