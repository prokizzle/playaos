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
  return { onConflictDoNothing };
});
txInsert.mockReturnValue({ values });
const txExecute = vi.fn(async (_query: unknown) => undefined);
const fakeTx = { insert: txInsert, execute: txExecute };

vi.mock("@playa-os/db", () => {
  const table = (name: string) => ({ __table: name });
  return {
    dbAdmin: { transaction: vi.fn(async (cb: (tx: unknown) => unknown) => cb(fakeTx)) },
    profiles: table("profiles"),
    applications: table("applications"),
    memberCampYears: table("member_camp_years"),
    payments: table("payments"),
    duesPayments: table("dues_payments"),
    shelters: table("shelters"),
    shelterAssignments: table("shelter_assignments"),
    feeTiers: table("fee_tiers"),
    feeAssignments: table("fee_assignments"),
    givebutterWidgets: table("givebutter_widgets"),
    importantDates: table("important_dates"),
    packingListCategories: table("packing_list_categories"),
    packingListItems: table("packing_list_items"),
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
    emailBroadcastRecipients: table("email_broadcast_recipients"),
    deviceTokens: table("device_tokens"),
    dismissedDuplicates: table("dismissed_duplicates"),
    appConfig: table("app_config"),
    applicationAuditLogs: table("application_audit_logs"),
    discountsApplied: table("discounts_applied"),
  };
});

vi.mock("./migration-id-map", () => ({
  recordMappings: vi.fn().mockResolvedValue(undefined),
  loadLookup: vi.fn().mockResolvedValue(new Map([["src", "tgt"]])),
}));

// The fake @playa-os/db tables aren't real Drizzle tables, so stub getTableColumns to hand back an
// `id` column object the insert chain can project (the fake `returning` ignores the projection).
vi.mock("drizzle-orm", () => ({
  getTableColumns: (t: unknown) => ({ id: t }),
  sql: (strings: TemplateStringsArray) => strings.join(""),
}));

import { dbAdmin } from "@playa-os/db";

import { createRunnerPorts } from "./migration-execute";
import { loadLookup as loadIdMap, recordMappings as recordIdMap } from "./migration-id-map";

const CONFIG = { orgId: "org-1", projectUrl: "https://abcd.supabase.co", serviceRoleKey: "svc-key" };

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

describe("readSource", () => {
  it("paginates until a short page and returns every row", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(pageResponse(makeRows(0, 1000), "0-999/1500"))
      .mockResolvedValueOnce(pageResponse(makeRows(1000, 1500), "1000-1499/1500"));
    vi.stubGlobal("fetch", fetchMock);

    const ports = createRunnerPorts(CONFIG);
    const rows = await ports.readSource("members");

    expect(rows).toHaveLength(1500);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // First call requests the first page with a Range header against the normalized source URL.
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://abcd.supabase.co/rest/v1/members?select=*");
    expect((init.headers as Record<string, string>).range).toBe("0-999");
    expect(init.redirect).toBe("manual");
  });

  it("throws when the source rejects the service role key", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(statusResponse(401)));
    const ports = createRunnerPorts(CONFIG);
    await expect(ports.readSource("members")).rejects.toThrow(/rejected/);
  });

  it("throws when the source redirects the read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        status: 0,
        ok: false,
        type: "opaqueredirect",
        headers: new Headers(),
      } as unknown as Response),
    );
    const ports = createRunnerPorts(CONFIG);
    await expect(ports.readSource("members")).rejects.toThrow(/redirected/);
  });

  it("forwards the abort signal to the source fetch", async () => {
    const fetchMock = vi.fn().mockResolvedValue(pageResponse([], "0-0/0"));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();

    const ports = createRunnerPorts(CONFIG, controller.signal);
    await ports.readSource("members");

    expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal);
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
    const ids = await ports.writeRows("profiles", []);
    expect(ids).toEqual([]);
    expect(dbAdmin.transaction).not.toHaveBeenCalled();
  });

  it("chunks large batches and returns every inserted id", async () => {
    const ports = createRunnerPorts(CONFIG);
    const rows = Array.from({ length: 600 }, (_, i) => ({ id: String(i) }));

    const ids = await ports.writeRows("profiles", rows);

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
    await ports.writeRows("profiles", [{ id: "1" }]);
    expect(txExecute).toHaveBeenCalledTimes(1);
    expect(String(txExecute.mock.calls[0][0])).toMatch(/set constraints all deferred/i);
  });

  it("returns only the inserted ids when conflict-ignore drops some rows", async () => {
    // The DB inserted only 2 of the 3 submitted rows (one PK conflict was ignored).
    returning.mockResolvedValueOnce([{ id: "1" }, { id: "3" }]);
    const ports = createRunnerPorts(CONFIG);

    const ids = await ports.writeRows("profiles", [{ id: "1" }, { id: "2" }, { id: "3" }]);

    expect(ids).toEqual(["1", "3"]);
  });
});

describe("recordMappings / loadLookup", () => {
  it("records mappings keyed by the map key, stamped with the org", async () => {
    const ports = createRunnerPorts(CONFIG);
    await ports.recordMappings("members", [{ sourceUuid: "u1", targetId: "p1" }]);

    expect(recordIdMap).toHaveBeenCalledWith(fakeTx, "org-1", [
      { sourceTable: "members", sourceUuid: "u1", targetId: "p1" },
    ]);
  });

  it("loads the lookup for the org + map key", async () => {
    const ports = createRunnerPorts(CONFIG);
    const map = await ports.loadLookup("members");

    expect(loadIdMap).toHaveBeenCalledWith(fakeTx, "org-1", "members");
    expect(map.get("src")).toBe("tgt");
  });
});
