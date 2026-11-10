// @vitest-environment node

import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { listDocuments } from "../queries/documents";
import { listImportantDates } from "../queries/important-dates";
import { listMeetings } from "../queries/meetings";
import { listVendors } from "../queries/vendors";
import { randomUUID } from "node:crypto";

// ADR-132: an event read returns the event's rows plus its year's unscoped (`event_id IS NULL`)
// rows, so a year matched to one event keeps its legacy and shared records. Another event's rows,
// other years and other organizations never match.
const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_SHARED_ROWS_QUERY_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_SHARED_ROWS_QUERY_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const YEAR = 2037;
const ids = {
  org: randomUUID(),
  otherOrg: randomUUID(),
  mainEvent: randomUUID(),
  nextYearEvent: randomUUID(),
  regionalEvent: randomUUID(),
  otherEvent: randomUUID(),
  mainDoc: randomUUID(),
  regionalDoc: randomUUID(),
  sharedDoc: randomUUID(),
  priorYearDoc: randomUUID(),
  otherOrgDoc: randomUUID(),
  mainMeeting: randomUUID(),
  regionalMeeting: randomUUID(),
  legacyMeeting: randomUUID(),
  mainDate: randomUUID(),
  regionalDate: randomUUID(),
  systemDate: randomUUID(),
  mainVendor: randomUUID(),
  regionalVendor: randomUUID(),
  annualVendor: randomUUID(),
  priorYearVendor: randomUUID(),
  reusedVendor: randomUUID(),
};

const sortedIds = (rows: { id: string }[]) => rows.map((row) => row.id).sort();

describe.skipIf(!client)("event reads keep the year's unscoped rows", () => {
  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      for (const table of [
        "vendor_quotes",
        "vendors",
        "important_dates",
        "meetings",
        "documents",
        "legacy_camp_year_details",
        "events",
      ]) {
        await tx`DELETE FROM ${tx(`public.${table}`)} WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      }
      await tx`DELETE FROM public.organizations WHERE id IN (${ids.org}, ${ids.otherOrg})`;
    });
    await client.end();
  });

  it("returns an event's rows plus the year's unscoped rows, never a same-year event's", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");

    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES
        (${ids.org}, 'Synthetic Shared Rows Org', ${`shared-rows-${ids.org}`}),
        (${ids.otherOrg}, 'Synthetic Other Shared Rows Org', ${`shared-rows-${ids.otherOrg}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.mainEvent}, ${ids.org}, 'main-event', 'Main Event', 'published', '2037-08-01', '2037-08-07', 'UTC'),
        (${ids.regionalEvent}, ${ids.org}, 'regional-event', 'Regional Event', 'published', '2037-05-01', '2037-05-02', 'UTC'),
        (${ids.nextYearEvent}, ${ids.org}, 'next-year-event', 'Next Year Event', 'published', '2038-08-01', '2038-08-07', 'UTC'),
        (${ids.otherEvent}, ${ids.otherOrg}, 'other-event', 'Other Org Event', 'published', '2037-08-01', '2037-08-07', 'UTC')`;
      await tx`INSERT INTO public.documents (id, org_id, event_id, name, document_type, year) VALUES
        (${ids.mainDoc}, ${ids.org}, ${ids.mainEvent}, 'Main waiver', 'waiver', ${YEAR}),
        (${ids.regionalDoc}, ${ids.org}, ${ids.regionalEvent}, 'Regional waiver', 'waiver', ${YEAR}),
        (${ids.sharedDoc}, ${ids.org}, NULL, 'Camp handbook', 'guide', ${YEAR}),
        (${ids.priorYearDoc}, ${ids.org}, NULL, 'Old handbook', 'guide', ${YEAR - 1}),
        (${ids.otherOrgDoc}, ${ids.otherOrg}, NULL, 'Other camp handbook', 'guide', ${YEAR})`;
      await tx`INSERT INTO public.meetings (id, org_id, event_id, title, year) VALUES
        (${ids.mainMeeting}, ${ids.org}, ${ids.mainEvent}, 'Main prep', ${YEAR}),
        (${ids.regionalMeeting}, ${ids.org}, ${ids.regionalEvent}, 'Regional prep', ${YEAR}),
        (${ids.legacyMeeting}, ${ids.org}, NULL, 'Legacy all-hands', ${YEAR})`;
      // The legacy camp year was migrated into the main event, so only that event inherits its meetings.
      await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status) VALUES
        (${ids.org}, ${ids.mainEvent}, ${YEAR}, 'finalized')`;
      await tx`INSERT INTO public.important_dates (id, org_id, event_id, title, date, year) VALUES
        (${ids.mainDate}, ${ids.org}, ${ids.mainEvent}, 'Gate opens', '2037-08-01', ${YEAR}),
        (${ids.regionalDate}, ${ids.org}, ${ids.regionalEvent}, 'Regional gate', '2037-05-01', ${YEAR}),
        (${ids.systemDate}, ${ids.org}, NULL, 'Dues deadline', '2037-06-01', ${YEAR})`;
      await tx`INSERT INTO public.vendors (id, org_id, name, year) VALUES
        (${ids.mainVendor}, ${ids.org}, 'Main caterer', ${YEAR}),
        (${ids.regionalVendor}, ${ids.org}, 'Regional caterer', ${YEAR}),
        (${ids.annualVendor}, ${ids.org}, 'Water truck', ${YEAR}),
        (${ids.priorYearVendor}, ${ids.org}, 'Old water truck', ${YEAR - 1}),
        (${ids.reusedVendor}, ${ids.org}, 'Ice delivery', ${YEAR})`;
      await tx`INSERT INTO public.vendor_quotes (org_id, vendor_id, event_id, year) VALUES
        (${ids.org}, ${ids.mainVendor}, ${ids.mainEvent}, ${YEAR}),
        (${ids.org}, ${ids.regionalVendor}, ${ids.regionalEvent}, ${YEAR}),
        (${ids.org}, ${ids.annualVendor}, NULL, ${YEAR}),
        (${ids.org}, ${ids.reusedVendor}, ${ids.nextYearEvent}, ${YEAR + 1})`;
    });

    const mainDocs = await listDocuments(ids.org, { eventId: ids.mainEvent, year: YEAR });
    expect(sortedIds(mainDocs)).toEqual([ids.mainDoc, ids.sharedDoc].sort());
    const regionalDocs = await listDocuments(ids.org, { eventId: ids.regionalEvent, year: YEAR });
    expect(sortedIds(regionalDocs)).toEqual([ids.regionalDoc, ids.sharedDoc].sort());
    // Without a year the event reads only its own rows.
    expect(sortedIds(await listDocuments(ids.org, { eventId: ids.mainEvent }))).toEqual([ids.mainDoc]);

    // Meetings follow provenance (playa-0i3qp.11.22): an event-less meeting belongs to the event its
    // camp year was migrated into, not to every event that shares the year.
    const mainMeetings = await listMeetings(ids.org, { scope: { kind: "event", eventId: ids.mainEvent } });
    expect(sortedIds(mainMeetings)).toEqual([ids.mainMeeting, ids.legacyMeeting].sort());
    const regionalMeetings = await listMeetings(ids.org, { scope: { kind: "event", eventId: ids.regionalEvent } });
    expect(sortedIds(regionalMeetings)).toEqual([ids.regionalMeeting]);
    const annualMeetings = await listMeetings(ids.org, { scope: { kind: "annual", year: YEAR } });
    expect(sortedIds(annualMeetings)).toEqual([ids.legacyMeeting]);

    const mainDates = await listImportantDates(ids.org, { kind: "event", eventId: ids.mainEvent });
    expect(sortedIds(mainDates)).toEqual([ids.mainDate, ids.systemDate].sort());

    const mainVendors = await listVendors(ids.org, { eventId: ids.mainEvent, year: YEAR });
    // Work for another year's event does not take a vendor out of this year's annual set.
    expect(sortedIds(mainVendors)).toEqual([ids.mainVendor, ids.annualVendor, ids.reusedVendor].sort());
    const regionalVendors = await listVendors(ids.org, { eventId: ids.regionalEvent, year: YEAR });
    expect(sortedIds(regionalVendors)).toEqual([ids.regionalVendor, ids.annualVendor, ids.reusedVendor].sort());
  });
});
