// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A single fake transaction whose insert chain echoes the inserted rows' ids, shared by the
// dbAdmin mock so assertions can inspect the calls.
const txInsert = vi.fn();
const txState: { lastChunk: { id?: unknown }[] } = { lastChunk: [] };
const returning = vi.fn(async () => txState.lastChunk.map((r) => ({ id: r.id })));
const onConflictDoNothing = vi.fn(() => ({ returning }));
const values = vi.fn((chunk: { id?: unknown }[]) => {
  txState.lastChunk = chunk;
  return { onConflictDoNothing, returning };
});
const findFeeTier = vi.fn();
const writeImportedCampYearRows = vi.fn(async (..._args: unknown[]) => ({
  insertedIds: ["p-1"],
  refused: 0,
  warnings: [],
}));
vi.mock("./migration-camp-years", () => ({
  writeImportedCampYearRows: (...args: unknown[]) => writeImportedCampYearRows(...args),
}));
txInsert.mockReturnValue({ values });
const txExecute = vi.fn(async (_query: unknown) => undefined);
const fakeTx = { insert: txInsert, execute: txExecute };

vi.mock("@playa-os/db", () => {
  const table = (name: string) => ({ __table: name });
  return {
    dbAdmin: {
      transaction: vi.fn(async (cb: (tx: unknown) => unknown) => cb(fakeTx)),
      query: { feeTiers: { findFirst: (...args: unknown[]) => findFeeTier(...args) } },
    },
    profiles: table("profiles"),
    organizations: table("organizations"),
    applications: table("applications"),
    payments: table("payments"),
    duesPayments: table("dues_payments"),
    shelters: table("shelters"),
    shelterAssignments: table("shelter_assignments"),
    shelterPayerRequests: table("shelter_payer_requests"),
    feeTiers: { ...table("fee_tiers"), id: "id", orgId: "org_id", name: "name", year: "year", isActive: "is_active" },
    feeAssignments: table("fee_assignments"),
    givebutterWidgets: table("givebutter_widgets"),
    givebutterTierMappings: table("givebutter_tier_mappings"),
    importantDates: table("important_dates"),
    packingListCategories: table("packing_list_categories"),
    packingListItems: table("packing_list_items"),
    containers: table("containers"),
    packingItemPlacements: table("packing_item_placements"),
    packingItemStatus: table("packing_item_status"),
    personalItems: table("personal_items"),
    globalAccounts: table("global_accounts"),
    checklistCategories: table("checklist_categories"),
    checklistItems: table("checklist_items"),
    memberTags: table("member_tags"),
    memberTagAssignments: table("member_tag_assignments"),
    documents: table("documents"),
    documentSignatures: table("document_signatures"),
    shiftTypes: table("shift_types"),
    shifts: table("shifts"),
    shiftSignups: table("shift_signups"),
    interviewers: table("interviewers"),
    interviewerAvailability: table("interviewer_availability"),
    bookingLinks: table("booking_links"),
    interviewBookings: table("interview_bookings"),
    meetings: table("meetings"),
    meetingDateOptions: table("meeting_date_options"),
    meetingRsvps: table("meeting_rsvps"),
    scholarships: table("scholarships"),
    playaResources: table("playa_resources"),
    sapAllocations: table("sap_allocations"),
    sapAssignments: table("sap_assignments"),
    sapDayAllocations: table("sap_day_allocations"),
    bikeTypes: table("bike_types"),
    bikeInventory: table("bike_inventory"),
    bikeRentals: table("bike_rentals"),
    emailBroadcasts: table("email_broadcasts"),
    emailLogs: table("email_logs"),
    emailBroadcastRecipients: table("email_broadcast_recipients"),
    deviceTokens: table("device_tokens"),
    dismissedDuplicates: table("dismissed_duplicates"),
    appConfig: table("app_config"),
    applicationAuditLogs: table("application_audit_logs"),
    discountsApplied: table("discounts_applied"),
    availabilityOverrides: table("availability_overrides"),
    discountCodes: table("discount_codes"),
    refundEvents: table("refund_events"),
    profileCalendarFeedTokens: table("profile_calendar_feed_tokens"),
  };
});

// The widget writer's locks, recorded in call order. The archived events come from `archivedNow`.
const lockCalls: string[] = [];
const archivedNow: { ids: string[] } = { ids: [] };
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({
  lockOrgKeyShare: vi.fn(async (_tx: unknown, orgId: string) => {
    lockCalls.push(`org:${orgId}`);
  }),
  lockOrgYearOwnership: vi.fn(async (_tx: unknown, orgId: string) => {
    lockCalls.push(`year-owner:${orgId}`);
  }),
}));
// The camp-year mapping as the writer re-reads it inside the insert transaction.
const yearEventsNow: { byYear: Record<number, string> } = { byYear: {} };
vi.mock("@playa-os/portal-data/settings/camp-year-event", () => ({
  campYearEvent: vi.fn(async (tx: unknown, _orgId: string, year: number) => {
    lockCalls.push(`year:${year}:${tx === fakeTx ? "tx" : "outside"}`);
    const id = yearEventsNow.byYear[year];
    return id ? { status: "mapped", event: { id, name: id, status: "draft" } } : { status: "missing" };
  }),
}));
vi.mock("@playa-os/portal-infra/errors/errors", () => ({
  EventReadOnlyError: class EventReadOnlyError extends Error {
    extra?: Record<string, unknown>;
  },
}));
vi.mock("@playa-os/portal-data/org/event-writable", async () => {
  const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
  return {
    assertEventsWritable: vi.fn(async (_tx: unknown, _orgId: string, ids: string[]) => {
      lockCalls.push(`events:${ids.join(",")}`);
      const archived = ids.filter((id) => archivedNow.ids.includes(id));
      if (archived.length === 0) return;
      const error = new EventReadOnlyError("archived");
      error.extra = { eventId: archived[0], eventIds: archived };
      throw error;
    }),
  };
});

// The TARGET project's GoTrue admin API, as provisionAuthUsers calls it.
const authUsers = vi.hoisted(() => ({ byEmail: new Map<string, string>(), created: [] as string[] }));
const createUser = vi.fn(async ({ email }: { email: string }) => {
  const existing = authUsers.byEmail.get(email);
  if (existing) return { data: { user: null }, error: { code: "email_exists", message: "already registered" } };
  const id = `auth-${authUsers.created.length + 1}`;
  authUsers.byEmail.set(email, id);
  authUsers.created.push(id);
  return { data: { user: { id } }, error: null };
});
const listUsers = vi.fn(async () => ({
  data: { users: [...authUsers.byEmail].map(([email, id]) => ({ email, id })) },
  error: null,
}));
vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServiceClient: () => ({ auth: { admin: { createUser, listUsers } } }),
}));
vi.mock("@playa-os/portal-infra/supabase/admin", () => ({
  buildSupabaseUserMetadata: () => ({}),
  isDuplicateSupabaseUserError: (error: { code?: string }) => error.code === "email_exists",
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

vi.mock("./migration-id-map", () => ({
  recordMappings: vi.fn().mockResolvedValue(undefined),
  loadLookup: vi.fn().mockResolvedValue(new Map([["src", "tgt"]])),
}));

// The fake @playa-os/db tables aren't real Drizzle tables, so stub getTableColumns to hand back an
// `id` column object the insert chain can project (the fake `returning` ignores the projection), plus
// a distinguishable `profileId` key for the tables keyed on their profile.
vi.mock("drizzle-orm", () => ({
  getTableColumns: (t: unknown) => ({ id: t, profileId: { profileKeyOf: t } }),
  and: (...conditions: unknown[]) => ({ and: conditions }),
  eq: (column: unknown, value: unknown) => ({ eq: [column, value] }),
  sql: (strings: TemplateStringsArray) => strings.join(""),
}));

import { dbAdmin } from "@playa-os/db";

import { createRunnerPorts } from "./migration-execute";
import { loadLookup as loadIdMap, recordMappings as recordIdMap } from "./migration-id-map";
import type { IdMapWrite } from "./migration-id-map-write";

const CONFIG = { orgId: "org-1", projectUrl: "https://abcd.supabase.co", serviceRoleKey: "svc-key" };

/** No source rows to map: the writer records nothing (an empty batch is a no-op in recordMappings). */
const NO_MAP: IdMapWrite = { mapKey: "t", entries: [] };

/** A PostgREST page Response stub: a JSON array body + a Content-Range total. */
function pageResponse(rows: unknown[], contentRange: string): Response {
  return {
    status: 206,
    ok: true,
    type: "default",
    headers: new Headers({ "content-range": contentRange }),
    json: async () => rows,
  } as unknown as Response;
}

function statusResponse(status: number): Response {
  return { status, ok: status >= 200 && status < 300, type: "default", headers: new Headers() } as unknown as Response;
}

const makeRows = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => ({ id: String(from + i) }));

beforeEach(() => {
  vi.clearAllMocks();
  txInsert.mockReturnValue({ values });
  txState.lastChunk = [];
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createRunnerPorts", () => {
  it("throws on a non-Supabase source URL", () => {
    expect(() => createRunnerPorts({ ...CONFIG, projectUrl: "http://evil.internal" })).toThrow();
  });
});

/** The source's OpenAPI document, giving `members` an `id` primary key. */
const SPEC_URL = "https://abcd.supabase.co/rest/v1/";
function specResponse(): Response {
  const spec = { definitions: { members: { properties: { id: { description: "This is a Primary Key.<pk/>" } } } } };
  return {
    status: 200,
    ok: true,
    type: "default",
    headers: new Headers(),
    json: async () => spec,
  } as unknown as Response;
}

/** Answer the spec fetch from {@link specResponse}, and every table read from `pages` in order. */
function sourceFetch(...pages: Response[]) {
  const queue = [...pages];
  return vi.fn(async (url: string, _init?: RequestInit) =>
    url === SPEC_URL ? specResponse() : (queue.shift() ?? pageResponse([], "*/0")),
  );
}

describe("readSource", () => {
  it("pages by primary key between two counts and returns every row", async () => {
    const fetchMock = sourceFetch(
      pageResponse([], "*/1500"),
      pageResponse(makeRows(0, 1000), "0-999/*"),
      pageResponse(makeRows(1000, 1500), "0-499/*"),
      pageResponse([], "*/*"),
      pageResponse([], "*/1500"),
    );
    vi.stubGlobal("fetch", fetchMock);

    const ports = createRunnerPorts(CONFIG);
    const rows = await ports.readSource("members");

    expect(rows).toHaveLength(1500);
    const reads = fetchMock.mock.calls.filter(([url]) => url !== SPEC_URL);
    expect(reads.map(([, init]) => init?.method)).toEqual(["HEAD", "GET", "GET", "GET", "HEAD"]);
    // The first page is ordered by key against the normalized source URL; later pages start after it.
    const [url, init] = reads[1] ?? [];
    expect(url).toBe("https://abcd.supabase.co/rest/v1/members?select=*&order=id.asc&limit=1000");
    if (!init) throw new Error("the first page read carried no request init");
    expect(init.redirect).toBe("manual");
    expect(new URL(String(reads[2]?.[0])).searchParams.get("or")).toBe('(id.gt."999")');
  });

  it("fetches the source's keys once for every table it reads", async () => {
    const one = () => [pageResponse([], "*/1"), pageResponse(makeRows(0, 1), "0-0/*"), pageResponse([], "*/*")];
    const fetchMock = sourceFetch(...one(), pageResponse([], "*/1"), ...one(), pageResponse([], "*/1"));
    vi.stubGlobal("fetch", fetchMock);

    const ports = createRunnerPorts(CONFIG);
    await ports.readSource("members");
    await ports.readSource("members");

    expect(fetchMock.mock.calls.filter(([url]) => url === SPEC_URL)).toHaveLength(1);
  });

  it("throws when the source rejects the service role key", async () => {
    vi.stubGlobal("fetch", sourceFetch(statusResponse(401)));
    const ports = createRunnerPorts(CONFIG);
    await expect(ports.readSource("members")).rejects.toThrow(/rejected reading "members"/);
  });

  it("throws when the source redirects the read", async () => {
    vi.stubGlobal(
      "fetch",
      sourceFetch({ status: 0, ok: false, type: "opaqueredirect", headers: new Headers() } as unknown as Response),
    );
    const ports = createRunnerPorts(CONFIG);
    await expect(ports.readSource("members")).rejects.toThrow(/redirected the read for "members"/);
  });

  it("forwards the abort signal to the source fetch", async () => {
    const fetchMock = sourceFetch(pageResponse([], "*/0"));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();

    const ports = createRunnerPorts(CONFIG, controller.signal);
    await ports.readSource("members");

    // The key lookup, both counts and the page read all carry it.
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    expect(fetchMock.mock.calls.every(([, init]) => init?.signal === controller.signal)).toBe(true);
  });

  it("rethrows the abort error as-is rather than masking it as a connectivity failure", async () => {
    const controller = new AbortController();
    controller.abort();
    const abortError = new DOMException("aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abortError));

    const ports = createRunnerPorts(CONFIG, controller.signal);
    await expect(ports.readSource("members")).rejects.toBe(abortError);
  });
});

describe("writeRows", () => {
  it("no-ops on an empty batch without opening a transaction", async () => {
    const ports = createRunnerPorts(CONFIG);
    const ids = await ports.writeRows("profiles", [], NO_MAP);
    expect(ids).toEqual([]);
    expect(dbAdmin.transaction).not.toHaveBeenCalled();
  });

  it("chunks large batches and returns every inserted id", async () => {
    const ports = createRunnerPorts(CONFIG);
    const rows = Array.from({ length: 600 }, (_, i) => ({ id: String(i) }));

    const ids = await ports.writeRows("profiles", rows, NO_MAP);

    expect(ids).toHaveLength(600);
    expect(ids[0]).toBe("0");
    // 600 rows / 500 chunk size → two inserts.
    expect(txInsert).toHaveBeenCalledTimes(2);
    expect(txInsert).toHaveBeenCalledWith({ __table: "profiles" });
    expect(onConflictDoNothing).toHaveBeenCalledTimes(2);
  });

  it("defers deferrable FK checks inside the write transaction (self-referential profiles)", async () => {
    // The chunked profiles insert can place a referrer before its referee; the DEFERRABLE self-FK must
    // be deferred to COMMIT or the whole table rolls back. See the PLA-1307 migration (DE-1307).
    const ports = createRunnerPorts(CONFIG);
    await ports.writeRows("profiles", [{ id: "1" }], NO_MAP);
    expect(txExecute).toHaveBeenCalledTimes(1);
    expect(String(txExecute.mock.calls[0][0])).toMatch(/set constraints all deferred/i);
  });

  it("returns only the inserted ids when conflict-ignore drops some rows", async () => {
    // The DB inserted only 2 of the 3 submitted rows (one PK conflict was ignored).
    returning.mockResolvedValueOnce([{ id: "1" }, { id: "3" }]);
    const ports = createRunnerPorts(CONFIG);

    const ids = await ports.writeRows("profiles", [{ id: "1" }, { id: "2" }, { id: "3" }], NO_MAP);

    expect(ids).toEqual(["1", "3"]);
  });

  it("never inserts member_camp_years rows directly (playa-0i3qp.11.5.16)", async () => {
    const ports = createRunnerPorts(CONFIG);
    txInsert.mockClear();

    await expect(ports.writeRows("member_camp_years", [{ id: "2" }], NO_MAP)).rejects.toThrow(
      "Camp year rows require the event participation writer",
    );
    expect(txInsert).not.toHaveBeenCalled();
  });

  it("routes camp year rows to the participation import for the session's org", async () => {
    const ports = createRunnerPorts(CONFIG);
    const rows = [{ sourceUuid: "mcy-1", row: { user_id: "p", year: 2024 } }];

    await expect(ports.writeCampYearRows?.(rows, "member_camp_years")).resolves.toEqual({
      insertedIds: ["p-1"],
      refused: 0,
      warnings: [],
    });
    expect(writeImportedCampYearRows).toHaveBeenCalledWith(
      CONFIG.orgId,
      rows,
      "member_camp_years",
      expect.any(Function),
      // No lease fence: these ports were built without one.
      undefined,
    );
  });
});

describe("writeYearEventRows (playa-0i3qp.11.96, playa-0i3qp.11.5.13)", () => {
  beforeEach(() => {
    lockCalls.length = 0;
    archivedNow.ids = [];
    yearEventsNow.byYear = {};
  });

  it("locks the org, then the rows' events, inside the insert transaction", async () => {
    const ports = createRunnerPorts(CONFIG);
    const rows = [
      { id: "w1", event_id: "event-b" },
      { id: "w2", event_id: "event-a" },
      { id: "w3", event_id: "event-b" },
      { id: "w4", event_id: null },
    ];

    const result = await ports.writeYearEventRows?.("givebutter_widgets", rows, NO_MAP);

    expect(lockCalls).toEqual(["year-owner:org-1", "org:org-1", "events:event-b,event-a"]);
    expect(dbAdmin.transaction).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ insertedIds: ["w1", "w2", "w3", "w4"], archivedEventIds: [], changedYears: [] });
  });

  it("writes no row of an event archived since the year lookup", async () => {
    archivedNow.ids = ["event-a"];
    const ports = createRunnerPorts(CONFIG);

    const result = await ports.writeYearEventRows?.(
      "applications",
      [
        { id: "w1", event_id: "event-a" },
        { id: "w2", event_id: null },
      ],
      NO_MAP,
    );

    expect(values).toHaveBeenCalledWith([{ id: "w2", event_id: null }]);
    expect(result).toEqual({ insertedIds: ["w2"], archivedEventIds: ["event-a"], changedYears: [] });
  });

  it("rechecks an annual row's year guard under lock and drops it when that event is archived", async () => {
    archivedNow.ids = ["event-y"];
    const ports = createRunnerPorts(CONFIG);

    const result = await ports.writeYearEventRows?.(
      "meetings",
      [
        { id: "w1", event_id: null },
        { id: "w2", event_id: null },
      ],
      NO_MAP,
      [[null, "event-y"], [null]],
    );

    expect(lockCalls).toEqual(["year-owner:org-1", "org:org-1", "events:event-y"]);
    expect(values).toHaveBeenCalledWith([{ id: "w2", event_id: null }]);
    expect(result).toEqual({ insertedIds: ["w2"], archivedEventIds: ["event-y"], changedYears: [] });
  });

  it("re-reads each row's year under the year-ownership lock and writes no row of a year mapped since", async () => {
    // A second run mapped 2071 after this run's attribution read it as unmapped (event_id NULL).
    yearEventsNow.byYear = { 2071: "event-new", 2072: "event-2072" };
    const ports = createRunnerPorts(CONFIG);

    const result = await ports.writeYearEventRows?.(
      "shifts",
      [
        { id: "w1", event_id: null },
        { id: "w2", event_id: "event-2072" },
        { id: "w3", event_id: null },
      ],
      NO_MAP,
      [[null], ["event-2072"], [null]],
      [{ year: 2071, eventId: null }, { year: 2072, eventId: "event-2072" }, null],
    );

    // The year lock comes first and the years are read inside the insert transaction.
    expect(lockCalls).toEqual(["year-owner:org-1", "year:2071:tx", "year:2072:tx", "org:org-1", "events:event-2072"]);
    expect(values).toHaveBeenCalledWith([
      { id: "w2", event_id: "event-2072" },
      { id: "w3", event_id: null },
    ]);
    expect(result).toEqual({ insertedIds: ["w2", "w3"], archivedEventIds: [], changedYears: [2071] });
  });
});

describe("writeRows — tables keyed on something other than id", () => {
  it("projects a calendar feed token row's profile_id key, not a missing id", async () => {
    returning.mockResolvedValueOnce([{ id: "profile-1" }]);
    const ports = createRunnerPorts(CONFIG);
    const ids = await ports.writeRows(
      "profile_calendar_feed_tokens",
      [{ profile_id: "profile-1", token: "t" }],
      NO_MAP,
    );
    expect(ids).toEqual(["profile-1"]);
    expect(returning).toHaveBeenCalledWith({ id: { profileKeyOf: { __table: "profile_calendar_feed_tokens" } } });
  });
});

describe("writeRows — strict-conflict tables", () => {
  it("does not conflict-ignore a givebutter_tier_mappings insert", async () => {
    const ports = createRunnerPorts(CONFIG);
    const ids = await ports.writeRows("givebutter_tier_mappings", [{ id: "m1" }], NO_MAP);
    expect(ids).toEqual(["m1"]);
    expect(onConflictDoNothing).not.toHaveBeenCalled();
  });

  it("fails the table on an existing tier mapping instead of silently keeping either side", async () => {
    returning.mockRejectedValueOnce(Object.assign(new Error("duplicate key"), { code: "23505" }));
    const ports = createRunnerPorts(CONFIG);
    await expect(ports.writeRows("givebutter_tier_mappings", [{ id: "m1" }], NO_MAP)).rejects.toThrow(
      /already has a row for this target; reconcile/,
    );
  });

  it("rethrows other insert failures unchanged", async () => {
    const boom = new Error("connection reset");
    returning.mockRejectedValueOnce(boom);
    const ports = createRunnerPorts(CONFIG);
    await expect(ports.writeRows("givebutter_tier_mappings", [{ id: "m1" }], NO_MAP)).rejects.toBe(boom);
  });
});

describe("validateBaseDuesTier", () => {
  it("accepts the org's active base_dues tier for the camp year", async () => {
    findFeeTier.mockResolvedValueOnce({ id: "tier-1" });
    const ports = createRunnerPorts(CONFIG);
    await expect(ports.validateBaseDuesTier?.("tier-1", 2026)).resolves.toBeUndefined();
    expect(findFeeTier).toHaveBeenCalledWith({
      where: {
        and: [
          { eq: ["id", "tier-1"] },
          { eq: ["org_id", "org-1"] },
          { eq: ["name", "base_dues"] },
          { eq: ["year", 2026] },
          { eq: ["is_active", true] },
        ],
      },
    });
  });

  it("rejects a tier that is not the year's active base_dues tier", async () => {
    findFeeTier.mockResolvedValueOnce(undefined);
    const ports = createRunnerPorts(CONFIG);
    await expect(ports.validateBaseDuesTier?.("tier-1", 2026)).rejects.toThrow(/active base_dues tier for 2026/);
  });
});

describe("id-map writes share the row transaction (playa-0i3qp.11.115)", () => {
  it("records the inserted rows' mappings inside the write transaction", async () => {
    const ports = createRunnerPorts(CONFIG);
    await ports.writeRows("profiles", [{ id: "p1" }], {
      mapKey: "members",
      entries: [{ sourceUuid: "u1", targetId: "p1" }],
    });

    expect(dbAdmin.transaction).toHaveBeenCalledTimes(1);
    expect(recordIdMap).toHaveBeenCalledWith(fakeTx, "org-1", [
      { sourceTable: "members", sourceUuid: "u1", targetId: "p1" },
    ]);
  });

  it("maps only the rows the insert kept", async () => {
    returning.mockResolvedValueOnce([{ id: "p1" }]);
    const ports = createRunnerPorts(CONFIG);
    await ports.writeRows("profiles", [{ id: "p1" }, { id: "p2" }], {
      mapKey: "members",
      entries: [
        { sourceUuid: "u1", targetId: "p1" },
        { sourceUuid: "u2", targetId: "p2" },
      ],
    });

    expect(recordIdMap).toHaveBeenCalledWith(fakeTx, "org-1", [
      { sourceTable: "members", sourceUuid: "u1", targetId: "p1" },
    ]);
  });

  it("records nothing when the row insert fails, so the transaction rolls both back", async () => {
    returning.mockRejectedValueOnce(new Error("connection reset"));
    const ports = createRunnerPorts(CONFIG);
    await expect(
      ports.writeRows("profiles", [{ id: "p1" }], {
        mapKey: "members",
        entries: [{ sourceUuid: "u1", targetId: "p1" }],
      }),
    ).rejects.toThrow("connection reset");

    expect(recordIdMap).not.toHaveBeenCalled();
  });

  it("records a year-event table's mappings in its insert transaction", async () => {
    lockCalls.length = 0;
    archivedNow.ids = [];
    yearEventsNow.byYear = {};
    const ports = createRunnerPorts(CONFIG);
    await ports.writeYearEventRows?.("shifts", [{ id: "s1", event_id: null }], {
      mapKey: "shifts",
      entries: [{ sourceUuid: "src-s1", targetId: "s1" }],
    });

    expect(dbAdmin.transaction).toHaveBeenCalledTimes(1);
    expect(recordIdMap).toHaveBeenCalledWith(fakeTx, "org-1", [
      { sourceTable: "shifts", sourceUuid: "src-s1", targetId: "s1" },
    ]);
  });
});

describe("loadLookup", () => {
  it("loads the lookup for the org + map key", async () => {
    const ports = createRunnerPorts(CONFIG);
    const map = await ports.loadLookup("members");

    expect(loadIdMap).toHaveBeenCalledWith(fakeTx, "org-1", "members");
    expect(map.get("src")).toBe("tgt");
  });
});

describe("event-owned table write boundary (playa-0i3qp.11.96, playa-0i3qp.11.5.13)", () => {
  it.each(["givebutter_widgets", "applications", "shifts", "dues_payments", "meetings"] as const)(
    "rejects %s rows through the generic writer before any database mutation",
    async (table) => {
      const ports = createRunnerPorts(CONFIG);
      await expect(ports.writeRows(table, [{ id: "r1", event_id: "event-archived" }], NO_MAP)).rejects.toThrow(
        `${table} requires the event-checked writer`,
      );
      expect(txInsert).not.toHaveBeenCalled();
    },
  );
});

describe("global packing write boundary", () => {
  it("rejects global packing through the generic tenant writer before any database mutation", async () => {
    const ports = createRunnerPorts(CONFIG);
    await expect(
      ports.writeRows("personal_items", [{ id: "item", supabase_user_id: "unverified" }], NO_MAP),
    ).rejects.toThrow(/atomic/);
    expect(txInsert).not.toHaveBeenCalled();
  });
});

describe("provisionAuthUsers after a lost lease (playa-0i3qp.11.5.13)", () => {
  beforeEach(() => {
    authUsers.byEmail.clear();
    authUsers.created.length = 0;
    vi.mocked(recordIdMap).mockClear();
  });

  it("a stale run's auth user, created after its lease lapsed, is re-resolved by email on the next run", async () => {
    // GoTrue is outside the database, so the fence cannot stop the create: the stale run makes the
    // user, then its id-map write is refused.
    const lost = new Error("lease lost");
    const stale = createRunnerPorts(CONFIG, undefined, async () => {
      throw lost;
    });
    const member = { sourceMemberId: "m-1", email: "camper@example.com", name: "Pat Camper" };

    await expect(stale.provisionAuthUsers([member])).rejects.toBe(lost);
    expect(authUsers.created).toEqual(["auth-1"]);
    expect(recordIdMap).not.toHaveBeenCalled();

    // The next run (holding the lease) gets "already registered" and links the existing user.
    const next = createRunnerPorts(CONFIG, undefined, async () => undefined);
    const resolved = await next.provisionAuthUsers([member]);

    expect(resolved).toEqual(new Map([["m-1", "auth-1"]]));
    expect(authUsers.created).toEqual(["auth-1"]);
    expect(recordIdMap).toHaveBeenCalledWith(expect.anything(), CONFIG.orgId, [
      expect.objectContaining({ sourceUuid: "m-1", targetId: "auth-1" }),
    ]);
  });
});
