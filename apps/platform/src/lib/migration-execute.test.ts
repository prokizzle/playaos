// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A single fake transaction whose insert chain echoes the inserted rows' ids, shared by the
// dbAdmin mock so assertions can inspect the calls.
const txInsert = vi.fn();
const txState: { lastChunk: { id?: unknown }[] } = { lastChunk: [] };
// Echoes each inserted row (its id, and a link's event and code), as `returning` projects them.
const returning = vi.fn(
  async (..._projection: unknown[]): Promise<Record<string, unknown>[]> => txState.lastChunk.map((r) => ({ ...r })),
);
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
// Parent rows a group C child's writer reads FOR SHARE, by table name: `[id, eventId, profileId?]`.
const parentRows: Record<string, [string, string | null, string?][]> = {};
// What a locked read returns, where a test changes a row between the unlocked and the locked read.
const lockedParentRows: Record<string, [string, string | null, string?][]> = {};
const parentRowsOf = (table: string, rows = parentRows) =>
  (rows[table] ?? parentRows[table] ?? []).map(([id, eventId, profileId]) => ({
    id,
    eventId,
    profileId: profileId ?? null,
  }));
// The ids an `and(eq(...), inArray(column, ids))` condition names.
const idsIn = (condition: unknown): unknown[] =>
  ((condition as { and?: { inArray?: [unknown, unknown[]] }[] }).and ?? []).flatMap((c) => c.inArray?.[1] ?? []);
// Events with no dates or timezone, as the writer's window check reads them (`undatedEvents`).
const undatedNow: { ids: string[] } = { ids: [] };
// The pending account-deletion read (`profilesPendingDeletion`): no deletion is on record here.
const isPendingDeletionRead = (condition: unknown) =>
  JSON.stringify(condition ?? null).includes("account_deletions") ||
  JSON.stringify(condition ?? null).includes("EXISTS (SELECT 1 FROM");
// The id-map read behind an `importedOnly` parent (`importedTargets`): every id is an imported target
// unless a test lists it here, as a code the import did not create.
const notImported: { ids: string[] } = { ids: [] };
// Key bindings (#2512) read back what the writer recorded: the first binding of a key wins, as the
// id map's unique key and `on conflict do nothing` keep it in Postgres.
const isBindingRead = (condition: unknown) => JSON.stringify(condition ?? null).includes(KEY_TABLE_KEY);
const recordedBindings = (): { sourceUuid: string; targetId: string }[] => {
  const seen = new Map<string, string>();
  for (const [, , entries] of vi.mocked(recordIdMap).mock.calls)
    for (const e of entries as { sourceTable: string; sourceUuid: string; targetId: string }[])
      if (e.sourceTable === KEY_TABLE_KEY && !seen.has(e.sourceUuid)) seen.set(e.sourceUuid, e.targetId);
  return [...seen].map(([sourceUuid, targetId]) => ({ sourceUuid, targetId }));
};
// Earlier runs' bindings a test seeds, by key: they win over this run's.
const seededBindings: Record<string, string> = {};
const bindingRowsOf = (condition: unknown) => {
  const rows = [
    ...Object.entries(seededBindings).map(([sourceUuid, t]) => ({ sourceUuid, targetId: tableBindingId(t) })),
    ...recordedBindings().filter((r) => !(r.sourceUuid in seededBindings)),
  ];
  const text = JSON.stringify(condition ?? null);
  return rows.filter((r) => text.includes(`"${r.sourceUuid}"`));
};
const selectRowsOf = (table: string, condition: unknown) =>
  isPendingDeletionRead(condition)
    ? []
    : table === "migration_id_map" && isBindingRead(condition)
      ? bindingRowsOf(condition)
      : table === "migration_id_map"
        ? idsIn(condition)
            .filter((id) => !notImported.ids.includes(String(id)))
            .map((id) => ({ targetId: String(id) }))
        : table === "events"
          ? idsIn(condition)
              .filter((id) => undatedNow.ids.includes(String(id)))
              .map((id) => ({ id }))
          : parentRowsOf(table);
const txSelect = vi.fn(() => ({
  from: (t: { __table: string }) => ({
    // Awaited as is (the unlocked participation read), ordered (the window check), or ordered and locked.
    where: (condition: unknown) =>
      Object.assign(Promise.resolve(selectRowsOf(t.__table, condition)), {
        orderBy: () =>
          Object.assign(Promise.resolve(selectRowsOf(t.__table, condition)), {
            for: async (mode: string) => {
              // Payments, profiles, bikes and the other key-checked parents (`REFERENCED_PARENTS`, FOR KEY
              // SHARE) are locked by id, so the call records the ids in the order the writer sent them.
              const byId =
                ["payments", "profiles", "bike_inventory", "bike_types", "discount_codes"].includes(t.__table) ||
                (mode === "key share" && ["documents", "meeting_date_options"].includes(t.__table));
              lockCalls.push(byId ? `${t.__table}:${mode}:${idsIn(condition).join(",")}` : `${t.__table}:${mode}`);
              // Every id a by-id lock names is in the org unless a test seeds that table's rows: the
              // writer leaves out a row whose member, payment or other parent is missing (`parent_missing`).
              if (byId && !lockedParentRows[t.__table] && !parentRows[t.__table])
                return idsIn(condition).map((id) => ({ id: String(id) }));
              return parentRowsOf(t.__table, lockedParentRows);
            },
          }),
      }),
  }),
}));
const txDeleteWhere = vi.fn(async (_where: unknown) => undefined);
const txDelete = vi.fn((_table: unknown) => ({ where: txDeleteWhere }));
const fakeTx = { insert: txInsert, execute: txExecute, select: txSelect, delete: txDelete };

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
    accountDeletions: table("account_deletions"),
    appConfig: table("app_config"),
    applicationAuditLogs: table("application_audit_logs"),
    discountsApplied: table("discounts_applied"),
    availabilityOverrides: table("availability_overrides"),
    discountCodes: table("discount_codes"),
    migrationIdMap: table("migration_id_map"),
    discountCodeEvents: table("discount_code_events"),
    eventParticipations: table("event_participations"),
    events: { ...table("events"), id: "id", orgId: "org_id", startDate: "start_date", endDate: "end_date" },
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
    assertEventsWritable: vi.fn(
      async (_tx: unknown, _orgId: string, ids: string[], options: { lock?: string } = {}) => {
        // A FOR UPDATE lock is recorded with its mode; FOR SHARE, the default, is not.
        lockCalls.push(`events:${options.lock === "update" ? "update:" : ""}${ids.join(",")}`);
        const archived = ids.filter((id) => archivedNow.ids.includes(id));
        if (archived.length === 0) return;
        const error = new EventReadOnlyError("archived");
        error.extra = { eventId: archived[0], eventIds: archived };
        throw error;
      },
    ),
  };
});

// The TARGET project's GoTrue admin API, as provisionAuthUsers calls it.
const authUsers = vi.hoisted(() => ({
  byEmail: new Map<string, string>(),
  appMetadata: new Map<string, Record<string, unknown>>(),
  created: [] as string[],
}));
const createUser = vi.fn(async ({ email, app_metadata }: { email: string; app_metadata?: Record<string, unknown> }) => {
  const existing = authUsers.byEmail.get(email);
  if (existing) return { data: { user: null }, error: { code: "email_exists", message: "already registered" } };
  const id = `auth-${authUsers.created.length + 1}`;
  authUsers.byEmail.set(email, id);
  authUsers.appMetadata.set(email, app_metadata ?? {});
  authUsers.created.push(id);
  return { data: { user: { id } }, error: null };
});
const listUsers = vi.fn(async () => ({
  data: {
    users: [...authUsers.byEmail].map(([email, id]) => ({ email, id, app_metadata: authUsers.appMetadata.get(email) })),
  },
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

// The pre-check modules the writer imports reach the real Drizzle schema through this one, which the
// drizzle-orm stub below cannot build. The writer canonicalises with its own table map.
vi.mock("./migration-target-schema", () => {
  // The profile foreign-key columns of the tables these tests write (the real list comes from the schema).
  const profileColumns: Record<string, string[]> = {
    shift_signups: ["user_id"],
    meeting_rsvps: ["user_id"],
    document_signatures: ["user_id"],
    scholarships: ["user_id"],
    bike_rentals: ["member_id"],
    dues_payments: ["user_id"],
  };
  const paymentColumns: Record<string, string[]> = { dues_payments: ["payment_id"] };
  return {
    // The tables a key-binding error names (`tableOfBindingId` reads the table list).
    TARGET_TABLE_OBJECTS: { bike_types: {}, discount_codes: {}, profiles: {} },
    canonicalRowFor: (_table: string, row: Record<string, unknown>) => row,
    profileReferenceColumns: (table: string) => profileColumns[table] ?? [],
    paymentReferenceColumns: (table: string) => paymentColumns[table] ?? [],
  };
});

vi.mock("./migration-id-map", () => ({
  recordMappings: vi.fn().mockResolvedValue(undefined),
  loadLookup: vi.fn().mockResolvedValue(new Map([["src", "tgt"]])),
}));

// The fake @playa-os/db tables aren't real Drizzle tables, so stub getTableColumns to hand back an
// `id` column object the insert chain can project (the fake `returning` ignores the projection), plus
// a distinguishable `profileId` key for the tables keyed on their profile.
vi.mock("drizzle-orm", () => ({
  getTableColumns: (t: object) => ({ id: { ...t, name: "id" }, profileId: { profileKeyOf: t, name: "profile_id" } }),
  and: (...conditions: unknown[]) => ({ and: conditions }),
  inArray: (column: unknown, values: unknown[]) => ({ inArray: [column, values] }),
  eq: (column: unknown, value: unknown) => ({ eq: [column, value] }),
  isNull: (column: unknown) => ({ isNull: column }),
  or: (...conditions: unknown[]) => ({ or: conditions }),
  sql: (strings: TemplateStringsArray) => strings.join(""),
}));

import { dbAdmin } from "@playa-os/db";

import { createRunnerPorts } from "./migration-execute";
import { loadLookup as loadIdMap, recordMappings as recordIdMap } from "./migration-id-map";
import type { IdMapWrite } from "./migration-id-map-write";
import { KEY_TABLE_KEY, tableBindingId } from "./migration-key-bindings";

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
  for (const key of Object.keys(seededBindings)) delete seededBindings[key];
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

/** The keys the runner passes for a scholarship's code (`parentKeysOf`): the default plan's (#2512, A1). */
const CODE_KEYS = { discount_codes: ["scholarships:discount_codes"] } as const;

describe("writeYearEventRows (playa-0i3qp.11.96, playa-0i3qp.11.5.13)", () => {
  beforeEach(() => {
    lockCalls.length = 0;
    archivedNow.ids = [];
    undatedNow.ids = [];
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

  // Copilot 4554828623: a rental assigned a bike on an undated event would trip the window guard and
  // roll back the whole insert; the writer leaves those rows and writes the rest.
  it("writes no bike-assigned rental of an event without dates, and names the event", async () => {
    undatedNow.ids = ["event-a"];
    const ports = createRunnerPorts(CONFIG);

    const result = await ports.writeYearEventRows?.(
      "bike_rentals",
      [
        { id: "r1", event_id: "event-a", bike_id: "bike-1", status: "reserved" },
        { id: "r2", event_id: "event-a", status: "reserved" },
        { id: "r3", event_id: "event-a", bike_id: "bike-2", status: "returned" },
      ],
      NO_MAP,
    );

    expect(values).toHaveBeenCalledWith([
      { id: "r2", event_id: "event-a", status: "reserved" },
      { id: "r3", event_id: "event-a", bike_id: "bike-2", status: "returned" },
    ]);
    expect(result).toMatchObject({ insertedIds: ["r2", "r3"], undatedEventIds: ["event-a"] });
  });

  // The window trigger locks the event FOR UPDATE; the writer takes that mode first, after the
  // profiles and in the events' usual place, so the trigger re-locks instead of upgrading.
  it("locks a bike rental's events FOR UPDATE after its profiles, then its window bikes in id order", async () => {
    const ports = createRunnerPorts(CONFIG);

    await ports.writeYearEventRows?.(
      "bike_rentals",
      [
        { id: "r1", event_id: "event-b", member_id: "u-2", bike_id: "bike-2", status: "reserved" },
        { id: "r2", event_id: "event-a", member_id: "u-1" },
        { id: "r3", event_id: "event-a", member_id: "u-1", bike_id: "bike-1", status: "reserved" },
        // Not windowed: the trigger does not bump its bike, so neither does the writer.
        { id: "r4", event_id: "event-a", member_id: "u-1", bike_id: "bike-9", status: "returned" },
      ],
      NO_MAP,
    );

    // 22 (#2512): the window trigger bumps each bike in source row order; taken here first, in id
    // order, they cannot invert revalidate_event_bike_rentals' ORDER BY bike_id.
    expect(lockCalls).toEqual([
      "year-owner:org-1",
      "profiles:key share:u-1,u-2",
      "org:org-1",
      "events:update:event-b,event-a",
      "bike_inventory:no key update:bike-1,bike-2",
      // Then every bike the insert's key checks, windowed or not, FOR KEY SHARE in id order (`REFERENCED_PARENTS`).
      "bike_inventory:key share:bike-1,bike-2,bike-9",
    ]);
  });

  it("locks the payments a dues line references before its profiles and events", async () => {
    const ports = createRunnerPorts(CONFIG);

    await ports.writeYearEventRows?.(
      "dues_payments",
      [
        { id: "d1", event_id: "event-a", user_id: "u-1", payment_id: "pay-2", year: 2026 },
        { id: "d2", event_id: "event-a", user_id: "u-1", payment_id: "pay-1", year: 2026 },
      ],
      NO_MAP,
    );

    // 22 (#2512): a refund holds its payment FOR UPDATE, then reaches its rentals' events through the
    // window trigger; a payment key share the foreign key took after the event closed that cycle.
    expect(lockCalls.slice(0, 3)).toEqual([
      "year-owner:org-1",
      "payments:key share:pay-1,pay-2",
      "profiles:key share:u-1",
    ]);
    expect(lockCalls.indexOf("payments:key share:pay-1,pay-2")).toBeLessThan(lockCalls.indexOf("events:event-a"));
  });

  it("keeps FOR SHARE on every other table's events", async () => {
    const ports = createRunnerPorts(CONFIG);

    await ports.writeYearEventRows?.("shelters", [{ id: "s1", event_id: "event-a" }], NO_MAP);

    expect(lockCalls).toContain("events:event-a");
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

  it("links each written scholarship's code to its event before the insert, and an annual one to none", async () => {
    archivedNow.ids = ["event-gone"];
    txInsert.mockClear();
    values.mockClear();
    const ports = createRunnerPorts(CONFIG);

    await ports.writeYearEventRows?.(
      "scholarships",
      [
        { id: "s1", event_id: "event-a", discount_code_id: "code-1" },
        { id: "s2", event_id: "event-a", discount_code_id: "code-1" },
        { id: "s3", event_id: null, discount_code_id: "code-2" },
        { id: "s4", event_id: "event-gone", discount_code_id: "code-3" },
      ],
      NO_MAP,
      undefined,
      undefined,
      undefined,
      CODE_KEYS,
    );

    expect(txInsert.mock.calls.map(([table]) => table)).toEqual([
      { __table: "discount_code_events" },
      { __table: "scholarships" },
    ]);
    expect(values.mock.calls[0]?.[0]).toEqual([{ orgId: "org-1", eventId: "event-a", discountCodeId: "code-1" }]);
    expect(txDelete).not.toHaveBeenCalled();
  });

  // #2512 (Copilot overview): a code that exists in the org but that no id map of the org names as a
  // target was not created by the import. Linking it would enable it for the event's payments, so the
  // scholarship is withheld and the code gets no link, even when a plan got past assertOwnedReferences.
  it("withholds a scholarship whose code the import did not create, and links only the imported code", async () => {
    archivedNow.ids = [];
    notImported.ids = ["code-elsewhere"];
    txInsert.mockClear();
    values.mockClear();
    const ports = createRunnerPorts(CONFIG);

    try {
      const result = await ports.writeYearEventRows?.(
        "scholarships",
        [
          { id: "s1", event_id: "event-a", discount_code_id: "code-1" },
          { id: "s2", event_id: "event-a", discount_code_id: "code-elsewhere" },
        ],
        NO_MAP,
        undefined,
        undefined,
        undefined,
        CODE_KEYS,
      );

      expect(result?.missingParents).toEqual([null, "imported discount code"]);
      expect(values.mock.calls[0]?.[0]).toEqual([{ orgId: "org-1", eventId: "event-a", discountCodeId: "code-1" }]);
      expect(JSON.stringify(values.mock.calls)).not.toContain("code-elsewhere");
    } finally {
      notImported.ids = [];
    }
  });

  // #2512 A1: the writer accepts a code only under a key that writes discount codes. Without the
  // runner's keys it knows none, so it fails closed: every coded scholarship is withheld.
  it("withholds every coded scholarship when the runner passes no keys for its code", async () => {
    archivedNow.ids = [];
    txInsert.mockClear();
    values.mockClear();
    const ports = createRunnerPorts(CONFIG);

    const result = await ports.writeYearEventRows?.(
      "scholarships",
      [{ id: "s1", event_id: "event-a", discount_code_id: "code-1" }],
      NO_MAP,
    );

    expect(result?.missingParents).toEqual(["imported discount code"]);
    expect(JSON.stringify(values.mock.calls)).not.toContain("code-1");
  });

  // #2512 cross-run: a plan may claim a key for discount codes, but an earlier run bound that key to
  // bike types. Its id-map entries name bike types, so no code imported under it is trusted.
  it("withholds a scholarship whose code key an earlier run bound to another table", async () => {
    archivedNow.ids = [];
    seededBindings.K = "bike_types";
    txInsert.mockClear();
    values.mockClear();
    const ports = createRunnerPorts(CONFIG);

    const result = await ports.writeYearEventRows?.(
      "scholarships",
      [{ id: "s1", event_id: "event-a", discount_code_id: "code-1" }],
      NO_MAP,
      undefined,
      undefined,
      undefined,
      { discount_codes: ["K"] },
    );

    expect(result?.missingParents).toEqual(["imported discount code"]);
    expect(JSON.stringify(values.mock.calls)).not.toContain("code-1");
  });

  it("trusts a custom code key bound to discount codes", async () => {
    archivedNow.ids = [];
    seededBindings.K = "discount_codes";
    values.mockClear();
    const ports = createRunnerPorts(CONFIG);

    const result = await ports.writeYearEventRows?.(
      "scholarships",
      [{ id: "s1", event_id: "event-a", discount_code_id: "code-1" }],
      NO_MAP,
      undefined,
      undefined,
      undefined,
      { discount_codes: ["K"] },
    );

    expect(result).toBeDefined();
    expect(values.mock.calls[0]?.[0]).toEqual([{ orgId: "org-1", eventId: "event-a", discountCodeId: "code-1" }]);
  });

  // 22 (#2512): eligibility only for scholarships the transaction inserted. A row that meets an
  // existing id is not written, so the link created for it alone is removed before commit.
  it("removes a code-event link created only for a scholarship the insert skipped on conflict", async () => {
    archivedNow.ids = [];
    txInsert.mockClear();
    values.mockClear();
    txDelete.mockClear();
    txDeleteWhere.mockClear();
    returning
      .mockImplementationOnce(async () => [
        { eventId: "event-a", discountCodeId: "code-1" },
        { eventId: "event-b", discountCodeId: "code-9" },
      ])
      // s5 already exists, so only s1 is inserted.
      .mockImplementationOnce(async () => [{ id: "s1" }]);
    const ports = createRunnerPorts(CONFIG);

    const result = await ports.writeYearEventRows?.(
      "scholarships",
      [
        { id: "s1", event_id: "event-a", discount_code_id: "code-1" },
        { id: "s5", event_id: "event-b", discount_code_id: "code-9" },
      ],
      NO_MAP,
      undefined,
      undefined,
      undefined,
      CODE_KEYS,
    );

    expect(result?.insertedIds).toEqual(["s1"]);
    expect(txDelete).toHaveBeenCalledWith({ __table: "discount_code_events" });
    const where = JSON.stringify(txDeleteWhere.mock.calls[0]?.[0]);
    expect(where).toContain("event-b");
    expect(where).toContain("code-9");
    expect(where).not.toContain("event-a");
  });

  it("keeps a link that existed before the run even when its scholarship was skipped", async () => {
    archivedNow.ids = [];
    txDelete.mockClear();
    returning
      // The link already existed: nothing created here.
      .mockImplementationOnce(async () => [])
      .mockImplementationOnce(async () => []);
    const ports = createRunnerPorts(CONFIG);

    await ports.writeYearEventRows?.(
      "scholarships",
      [{ id: "s5", event_id: "event-b", discount_code_id: "code-9" }],
      NO_MAP,
    );

    expect(txDelete).not.toHaveBeenCalled();
  });

  describe("a group C child (Copilot 4553531337)", () => {
    beforeEach(() => {
      for (const key of Object.keys(parentRows)) delete parentRows[key];
      for (const key of Object.keys(lockedParentRows)) delete lockedParentRows[key];
    });

    it("locks the parent, then checks its event, and writes nothing under an archived parent event", async () => {
      parentRows.shifts = [["shift-1", "event-old"]];
      archivedNow.ids = ["event-old"];
      txInsert.mockClear();
      const ports = createRunnerPorts(CONFIG);

      const result = await ports.writeYearEventRows?.(
        "shift_signups",
        [{ id: "c1", shift_id: "shift-1", user_id: "u1", event_id: null }],
        NO_MAP,
        [[null]],
      );

      expect(lockCalls).toEqual([
        "year-owner:org-1",
        "profiles:key share:u1",
        "shifts:share",
        "org:org-1",
        "events:event-old",
      ]);
      expect(txInsert).not.toHaveBeenCalled();
      expect(result).toEqual({
        insertedIds: [],
        archivedEventIds: ["event-old"],
        changedYears: [],
        rowEvents: ["event-old"],
        inheritedChecks: [["event-old"]],
      });
    });

    it("writes the child with event_id NULL when its parent's event is writable", async () => {
      parentRows.meetings = [["meeting-1", "event-a"]];
      const ports = createRunnerPorts(CONFIG);

      const result = await ports.writeYearEventRows?.(
        "meeting_rsvps",
        [{ id: "r1", meeting_id: "meeting-1", user_id: "u1", event_id: null }],
        NO_MAP,
      );

      expect(values).toHaveBeenCalledWith([{ id: "r1", meeting_id: "meeting-1", user_id: "u1", event_id: null }]);
      expect(result?.rowEvents).toEqual(["event-a"]);
    });

    it("checks a signature against its document's event, else its application's, else its participation's", async () => {
      parentRows.documents = [
        ["doc-event", "event-doc"],
        ["doc-annual", null],
      ];
      parentRows.applications = [["app-1", "event-app"]];
      parentRows.event_participations = [["part-1", "event-part", "p-signer"]];
      const ports = createRunnerPorts(CONFIG);

      const result = await ports.writeYearEventRows?.(
        "document_signatures",
        [
          { id: "s1", document_id: "doc-event", application_id: "app-1", event_id: null },
          { id: "s2", document_id: "doc-annual", application_id: "app-1", event_id: null },
          { id: "s3", document_id: "doc-annual", participation_id: "part-1", event_id: null },
          { id: "s4", document_id: "doc-annual", event_id: null },
        ],
        NO_MAP,
      );

      expect(result?.rowEvents).toEqual(["event-doc", "event-app", "event-part", null]);
      // Every event each signature is checked against (`inheritedEvents`): s1's document and owner differ.
      expect(result?.inheritedChecks).toEqual([["event-doc", "event-app"], ["event-app"], ["event-part"], []]);
      // The participation's signer, then the document and the application, as the trigger locks them,
      // then the events; the participation FOR SHARE after its event (event SHARE before participation).
      expect(lockCalls).toEqual([
        "year-owner:org-1",
        "profiles:key share:p-signer",
        "documents:share",
        "applications:share",
        "org:org-1",
        "events:event-doc,event-app,event-part",
        "event_participations:share",
      ]);
    });

    it.each([
      ["event", ["part-1", "event-moved", "p-signer"]],
      ["member", ["part-1", "event-part", "p-other"]],
    ] as const)(
      "refuses the signatures when a participation's %s changed between the read and the lock",
      async (_what, moved) => {
        parentRows.documents = [["doc-annual", null]];
        parentRows.event_participations = [["part-1", "event-part", "p-signer"]];
        lockedParentRows.event_participations = [[...moved]];
        txInsert.mockClear();
        const ports = createRunnerPorts(CONFIG);

        await expect(
          ports.writeYearEventRows?.(
            "document_signatures",
            [{ id: "s1", document_id: "doc-annual", participation_id: "part-1", event_id: null }],
            NO_MAP,
          ),
        ).rejects.toThrow("A signature's participation changed during the import");
        expect(txInsert).not.toHaveBeenCalled();
      },
    );

    // Registration locks the profile, then the event (event-registration.ts). The writer's foreign keys
    // take every referenced profile, so it locks them all first, in one id-ordered statement, before
    // any parent or event (Copilot 4554531031).
    it("locks every referenced profile, signers included, in id order before the parents and events", async () => {
      parentRows.documents = [["doc-annual", null]];
      parentRows.applications = [["app-1", "event-app"]];
      parentRows.event_participations = [["part-1", "event-part", "u-b"]];
      const ports = createRunnerPorts(CONFIG);

      await ports.writeYearEventRows?.(
        "document_signatures",
        [
          { id: "s1", document_id: "doc-annual", application_id: "app-1", user_id: "u-c", event_id: null },
          { id: "s2", document_id: "doc-annual", application_id: "app-1", user_id: "U-A", event_id: null },
          { id: "s3", document_id: "doc-annual", participation_id: "part-1", event_id: null },
        ],
        NO_MAP,
      );

      expect(lockCalls).toEqual([
        "year-owner:org-1",
        "profiles:key share:u-a,u-b,u-c",
        "documents:share",
        "applications:share",
        "org:org-1",
        "events:event-app,event-part",
        "event_participations:share",
      ]);
    });

    it("locks a group B row's member before its event", async () => {
      const ports = createRunnerPorts(CONFIG);

      await ports.writeYearEventRows?.(
        "scholarships",
        [
          { id: "s1", user_id: "u-2", event_id: "event-a" },
          { id: "s2", user_id: "u-1", event_id: "event-a" },
        ],
        NO_MAP,
      );

      expect(lockCalls).toEqual(["year-owner:org-1", "profiles:key share:u-1,u-2", "org:org-1", "events:event-a"]);
    });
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
    expect(returning).toHaveBeenCalledWith({
      id: { profileKeyOf: { __table: "profile_calendar_feed_tokens" }, name: "profile_id" },
    });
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

describe("key bindings (#2512)", () => {
  const binding = (key: string, table: string) => ({
    sourceTable: KEY_TABLE_KEY,
    sourceUuid: key,
    targetId: tableBindingId(table),
  });

  it("binds a key to its table with the first rows under it, in the same transaction", async () => {
    const ports = createRunnerPorts(CONFIG);
    await ports.writeRows("bike_types", [{ id: "b1" }], {
      mapKey: "K",
      entries: [{ sourceUuid: "u1", targetId: "b1" }],
    });

    expect(dbAdmin.transaction).toHaveBeenCalledTimes(1);
    expect(recordIdMap).toHaveBeenCalledWith(fakeTx, "org-1", [binding("K", "bike_types")]);
    expect(recordIdMap).toHaveBeenCalledWith(fakeTx, "org-1", [{ sourceTable: "K", sourceUuid: "u1", targetId: "b1" }]);
  });

  it("binds nothing when the insert kept no row", async () => {
    returning.mockResolvedValueOnce([]);
    const ports = createRunnerPorts(CONFIG);
    await ports.writeRows("bike_types", [{ id: "b1" }], {
      mapKey: "K",
      entries: [{ sourceUuid: "u1", targetId: "b1" }],
    });

    expect(JSON.stringify(vi.mocked(recordIdMap).mock.calls)).not.toContain(KEY_TABLE_KEY);
  });

  it("refuses rows under a key an earlier run bound to another table, recording none of them", async () => {
    seededBindings.K = "bike_types";
    const ports = createRunnerPorts(CONFIG);

    await expect(
      ports.writeRows("discount_codes", [{ id: "c1" }], {
        mapKey: "K",
        entries: [{ sourceUuid: "u1", targetId: "c1" }],
      }),
    ).rejects.toMatchObject({ reason: "key_conflict", message: expect.stringContaining("names bike_types rows") });
    expect(recordIdMap).not.toHaveBeenCalledWith(fakeTx, "org-1", [
      { sourceTable: "K", sourceUuid: "u1", targetId: "c1" },
    ]);
  });

  it("refuses rows under a default key for another table without writing a binding", async () => {
    const ports = createRunnerPorts(CONFIG);

    await expect(
      ports.writeRows("discount_codes", [{ id: "c1" }], {
        mapKey: "bike_types",
        entries: [{ sourceUuid: "u1", targetId: "c1" }],
      }),
    ).rejects.toMatchObject({ reason: "key_conflict", message: expect.stringContaining("belongs to bike_types") });
    expect(recordIdMap).not.toHaveBeenCalled();
  });

  it("writes no binding for a reserved key", async () => {
    const ports = createRunnerPorts(CONFIG);
    await ports.writeRows("profiles", [{ id: "p1" }], {
      mapKey: "authuser:members",
      entries: [{ sourceUuid: "u1", targetId: "p1" }],
    });

    expect(JSON.stringify(vi.mocked(recordIdMap).mock.calls)).not.toContain(KEY_TABLE_KEY);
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
    authUsers.appMetadata.clear();
    authUsers.created.length = 0;
    vi.mocked(recordIdMap).mockClear();
  });

  it("never links an existing account this org's import did not create (PLAT-01)", async () => {
    // A real user who signed up on their own: no import stamp.
    authUsers.byEmail.set("victim@example.com", "victim-auth-id");
    const ports = createRunnerPorts(CONFIG, undefined, async () => undefined);

    const resolved = await ports.provisionAuthUsers([
      { sourceMemberId: "m-1", email: "victim@example.com", name: "Vic Tim" },
    ]);

    expect(resolved.size).toBe(0);
    expect(recordIdMap).not.toHaveBeenCalled();
  });

  it("never links an account created by another org's import (PLAT-01)", async () => {
    authUsers.byEmail.set("victim@example.com", "victim-auth-id");
    authUsers.appMetadata.set("victim@example.com", { migration_import_org_id: "org-other" });
    const ports = createRunnerPorts(CONFIG, undefined, async () => undefined);

    const resolved = await ports.provisionAuthUsers([
      { sourceMemberId: "m-1", email: "victim@example.com", name: "Vic Tim" },
    ]);

    expect(resolved.size).toBe(0);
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
