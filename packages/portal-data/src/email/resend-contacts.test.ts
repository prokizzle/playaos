import type { Resend } from "resend";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rows: [] as unknown[], annualDues: vi.fn() }));

// The annual sync reads the year's dues flags from listAnnualMemberDuesStatus (playa-0i3qp.11.123).
// By default it echoes the flags on each mocked profile row, as the former view join did.
vi.mock("@playa-os/db", () => ({ listAnnualMemberDuesStatus: mocks.annualDues }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => {
      const chain = Object.assign(Promise.resolve(mocks.rows), {
        from: () => chain,
        leftJoin: () => chain,
        where: () => chain,
        orderBy: () => chain,
      });
      return chain;
    },
  },
}));
vi.mock("./resend-client", () => ({
  enqueueResend: <T>(fn: () => Promise<T>) => fn(),
  getResend: vi.fn(),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import {
  createResendSegments,
  eventPropertySuffix,
  MAX_RESEND_PROPERTY_KEY,
  SCOPED_PROPERTIES,
  syncAllContacts,
} from "./resend-contacts";

const ANNUAL = { year: 2027 };

const member = (overrides: Record<string, unknown>) => ({
  id: "p",
  email: "member@example.com",
  name: "Mem Ber",
  role: "member",
  status: "active",
  hasPaidBaseDues: true,
  hasPaidRvDues: false,
  ownsRvShelter: false,
  campYearId: "cy",
  attendanceResponse: "attending",
  isBuildWeek: false,
  ticketStatus: "purchased",
  ...overrides,
});

function fakeResend(segmentMembers: Record<string, { id: string; email: string }[]>, missing: string[] = []) {
  const calls = {
    update: vi.fn(async ({ email }: { email: string }) =>
      missing.includes(email) ? { data: null, error: { statusCode: 404, message: "not found" } } : { data: {} },
    ),
    create: vi.fn(async () => ({ data: { id: "new" }, error: null })),
    add: vi.fn(async (_params: unknown) => ({ data: {}, error: null })),
    remove: vi.fn(async () => ({ data: {}, error: null })),
    list: vi.fn(async ({ segmentId }: { segmentId: string }) => ({
      data: { data: segmentMembers[segmentId] ?? [], has_more: false },
      error: null,
    })),
  };
  const resend = {
    contacts: {
      update: calls.update,
      create: calls.create,
      list: calls.list,
      segments: { add: calls.add, remove: calls.remove },
    },
  } as unknown as Resend;
  return { resend, calls };
}

function duesOf(rows: unknown[]) {
  return (rows as Record<string, unknown>[]).map((row) => ({
    userId: row.id,
    hasPaidBaseDues: row.hasPaidBaseDues,
    hasPaidRvDues: row.hasPaidRvDues,
    ownsRvShelter: row.ownsRvShelter,
  }));
}

beforeEach(() => {
  mocks.rows = [];
  mocks.annualDues.mockReset().mockImplementation(async () => duesOf(mocks.rows));
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("per-camp Resend contact sync", () => {
  it("removes stale segment members, creates new contacts, and adds missing memberships", async () => {
    mocks.rows = [
      member({ id: "paid", email: "Paid@Example.com" }),
      member({ id: "unpaid", email: "unpaid@example.com", hasPaidBaseDues: false }),
      member({ id: "nomail", email: "  " }),
    ];
    const { resend, calls } = fakeResend(
      {
        "seg-unpaid": [
          { id: "c-paid", email: "paid@example.com" },
          { id: "c-departed", email: "departed@example.com" },
        ],
        "seg-all": [{ id: "c-paid", email: "paid@example.com" }],
      },
      ["unpaid@example.com"],
    );
    const result = await syncAllContacts({
      orgId: "org",
      resend,
      scope: { year: 2027 },
      segmentIds: { unpaidDues: "seg-unpaid", allMembers: "seg-all", outstandingRsvp: "seg-unmanaged" },
    });

    expect(result).toEqual({ synced: 2, failed: 0, partial: false, resumeAfter: null, removalDone: true });
    // Stale: paid member and departed member leave the unpaid segment; unmanaged segments are untouched.
    expect(calls.remove).toHaveBeenCalledTimes(2);
    expect(calls.remove).toHaveBeenCalledWith({ contactId: "c-departed", segmentId: "seg-unpaid" });
    expect(calls.remove).toHaveBeenCalledWith({ contactId: "c-paid", segmentId: "seg-unpaid" });
    expect(calls.list).not.toHaveBeenCalledWith(expect.objectContaining({ segmentId: "seg-unmanaged" }));
    expect(calls.update).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "paid@example.com",
        properties: expect.objectContaining({ has_paid_base_dues: "true", is_attending: "true" }),
      }),
    );
    expect(calls.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "unpaid@example.com",
        segments: expect.arrayContaining([{ id: "seg-unpaid" }, { id: "seg-all" }]),
      }),
    );
    // Paid member is already in seg-all, so no add is needed.
    expect(calls.add).not.toHaveBeenCalled();
  });

  it("takes annual dues flags from the scope year's annual lines, never the latest-year view (playa-0i3qp.11.123)", async () => {
    mocks.rows = [
      member({ id: "listed", email: "listed@example.com" }),
      member({ id: "absent", email: "absent@example.com" }),
    ];
    // The profile rows no longer carry dues; only the year's annual lines do, and "absent" has none.
    mocks.annualDues.mockResolvedValue([
      { userId: "listed", hasPaidBaseDues: true, hasPaidRvDues: false, ownsRvShelter: false },
    ]);
    const { resend, calls } = fakeResend({});

    await syncAllContacts({
      orgId: "org",
      resend,
      scope: { year: 2024 },
      segmentIds: { unpaidDues: "seg-unpaid", allMembers: "seg-all" },
    });

    expect(mocks.annualDues).toHaveBeenCalledWith("org", 2024);
    expect(calls.update).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "listed@example.com",
        properties: expect.objectContaining({ has_paid_base_dues: "true" }),
      }),
    );
    expect(calls.update).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "absent@example.com",
        properties: expect.objectContaining({ has_paid_base_dues: "false" }),
      }),
    );
  });

  it("stops at the deadline and reports a partial run", async () => {
    mocks.rows = [member({})];
    const { resend, calls } = fakeResend({});
    const result = await syncAllContacts({
      orgId: "org",
      resend,
      scope: ANNUAL,
      segmentIds: {},
      deadlineAt: Date.now() - 1,
    });
    expect(result).toEqual({ synced: 0, failed: 0, partial: true, resumeAfter: null, removalDone: true });
    expect(calls.update).not.toHaveBeenCalled();
  });

  it("counts a failing contact without aborting the rest", async () => {
    mocks.rows = [member({ id: "a", email: "a@example.com" }), member({ id: "b", email: "b@example.com" })];
    const { resend, calls } = fakeResend({});
    calls.update.mockResolvedValueOnce({ data: null, error: { statusCode: 500, message: "boom" } });
    const result = await syncAllContacts({ orgId: "org", resend, scope: ANNUAL, segmentIds: {} });
    expect(result).toEqual({ synced: 1, failed: 1, partial: false, resumeAfter: null, removalDone: true });
  });

  describe("resuming a partial run", () => {
    const ids = [
      "00000000-0000-4000-8000-00000000000a",
      "00000000-0000-4000-8000-00000000000b",
      "00000000-0000-4000-8000-00000000000c",
    ];
    // Rows arrive in profile-id order, as `loadSyncRows` orders them.
    const rows = () => ids.map((id, i) => member({ id, email: `m${i}@example.com` }));

    /** A clock that runs out after `contacts` contact updates. */
    function deadlineAfter(calls: ReturnType<typeof fakeResend>["calls"], contacts: number) {
      let now = 0;
      vi.spyOn(Date, "now").mockImplementation(() => now);
      calls.update.mockImplementation(async () => {
        if (calls.update.mock.calls.length >= contacts) now = 100;
        return { data: {} };
      });
      return 50;
    }

    it("returns the last processed profile id when it stops at the deadline", async () => {
      mocks.rows = rows();
      const { resend, calls } = fakeResend({});
      const deadlineAt = deadlineAfter(calls, 1);
      const result = await syncAllContacts({ orgId: "org", resend, scope: ANNUAL, segmentIds: {}, deadlineAt });
      expect(result).toEqual({ synced: 1, failed: 0, partial: true, resumeAfter: ids[0], removalDone: true });
      expect(calls.update.mock.calls.map(([arg]) => arg.email)).toEqual(["m0@example.com"]);
    });

    it("continues after the cursor instead of starting over, then reports complete", async () => {
      mocks.rows = rows();
      const { resend, calls } = fakeResend({});
      const deadlineAt = deadlineAfter(calls, 1);
      const second = await syncAllContacts({
        orgId: "org",
        resend,
        scope: ANNUAL,
        segmentIds: {},
        deadlineAt,
        after: ids[0],
      });
      expect(second).toEqual({ synced: 1, failed: 0, partial: true, resumeAfter: ids[1], removalDone: true });
      expect(calls.update.mock.calls.map(([arg]) => arg.email)).toEqual(["m1@example.com"]);

      vi.restoreAllMocks();
      const fresh = fakeResend({});
      const final = await syncAllContacts({
        orgId: "org",
        resend: fresh.resend,
        scope: ANNUAL,
        segmentIds: {},
        after: ids[1],
      });
      expect(final).toEqual({ synced: 1, failed: 0, partial: false, resumeAfter: null, removalDone: true });
      expect(fresh.calls.update.mock.calls.map(([arg]) => arg.email)).toEqual(["m2@example.com"]);
    });

    it("keeps the incoming cursor when the deadline hits before any contact", async () => {
      mocks.rows = rows();
      const { resend, calls } = fakeResend({});
      const result = await syncAllContacts({
        orgId: "org",
        resend,
        scope: { year: 2027 },
        segmentIds: {},
        deadlineAt: Date.now() - 1,
        after: ids[1],
      });
      expect(result).toEqual({ synced: 0, failed: 0, partial: true, resumeAfter: ids[1], removalDone: true });
      expect(calls.update).not.toHaveBeenCalled();
    });

    it("still removes stale segment members on a resumed run", async () => {
      mocks.rows = rows();
      const { resend, calls } = fakeResend({ "seg-all": [{ id: "c-gone", email: "gone@example.com" }] });
      const result = await syncAllContacts({
        orgId: "org",
        resend,
        scope: { year: 2027 },
        segmentIds: { allMembers: "seg-all" },
        after: ids[2],
      });
      expect(result).toEqual({ synced: 0, failed: 0, partial: false, resumeAfter: null, removalDone: true });
      expect(calls.remove).toHaveBeenCalledWith({ contactId: "c-gone", segmentId: "seg-all" });
      expect(calls.update).not.toHaveBeenCalled();
    });

    it("reports removal unfinished when the deadline hits mid-removal, so the next call redoes it", async () => {
      mocks.rows = rows();
      const { resend, calls } = fakeResend({ "seg-all": [{ id: "c-gone", email: "gone@example.com" }] });
      const result = await syncAllContacts({
        orgId: "org",
        resend,
        scope: { year: 2027 },
        segmentIds: { allMembers: "seg-all" },
        deadlineAt: Date.now() - 1,
      });
      expect(result).toEqual({ synced: 0, failed: 0, partial: true, resumeAfter: null, removalDone: false });
      expect(calls.remove).not.toHaveBeenCalled();
    });

    it("skips the removal pass when resuming a sync whose removal already finished", async () => {
      mocks.rows = rows();
      const { resend, calls } = fakeResend({
        "seg-all": [
          { id: "c-gone", email: "gone@example.com" },
          { id: "c-2", email: "m2@example.com" },
        ],
      });
      const result = await syncAllContacts({
        orgId: "org",
        resend,
        scope: { year: 2027 },
        segmentIds: { allMembers: "seg-all" },
        after: ids[1],
        removalDone: true,
      });
      expect(result).toEqual({ synced: 1, failed: 0, partial: false, resumeAfter: null, removalDone: true });
      expect(calls.remove).not.toHaveBeenCalled();
      expect(calls.update.mock.calls.map(([arg]) => arg.email)).toEqual(["m2@example.com"]);
      // Membership is still listed, so an existing member is not re-added.
      expect(calls.add).not.toHaveBeenCalled();
    });
  });
});

describe("event-scoped contact sync (playa-0i3qp.11.4.13)", () => {
  const BURN = { id: "11111111-1111-4111-8111-111111111111", slug: "burn-2027", name: "Burn" };
  const RETREAT = { id: "22222222-2222-4222-8222-222222222222", slug: "retreat", name: "Retreat" };
  const participant = (overrides: Record<string, unknown>) => {
    const { campYearId: _unused, ...row } = member({ participationId: "ep", ...overrides });
    return row;
  };

  it("syncs two same-year events into distinct properties and their own segments", async () => {
    // Burn: attending, build week, no ticket yet. Retreat: not attending, ticket bought, unpaid.
    mocks.rows = [participant({ attendanceResponse: "attending", isBuildWeek: true, ticketStatus: null })];
    const burn = fakeResend({});
    await syncAllContacts({
      orgId: "org",
      resend: burn.resend,
      scope: { year: 2027, event: BURN },
      segmentIds: {
        needsTicket: "seg-burn-ticket",
        attendingBuildWeek: "seg-burn-build",
        unpaidDues: "seg-burn-unpaid",
      },
    });
    mocks.rows = [
      participant({
        attendanceResponse: "not_attending",
        isBuildWeek: false,
        ticketStatus: "purchased",
        hasPaidBaseDues: false,
      }),
    ];
    const retreat = fakeResend({});
    await syncAllContacts({
      orgId: "org",
      resend: retreat.resend,
      scope: { year: 2027, event: RETREAT },
      segmentIds: { needsTicket: "seg-ret-ticket", attendingBuildWeek: "seg-ret-build", unpaidDues: "seg-ret-unpaid" },
    });

    const burnProps = burn.calls.update.mock.calls[0]?.[0] as unknown as { properties: Record<string, string> };
    const retreatProps = retreat.calls.update.mock.calls[0]?.[0] as unknown as { properties: Record<string, string> };
    expect(burnProps.properties).toMatchObject({
      is_attending_burn2027_11111111: "true",
      is_build_week_burn2027_11111111: "true",
      ticket_status_burn2027_11111111: "unknown",
      has_paid_base_dues_burn2027_11111111: "true",
      member_status: "active",
    });
    expect(retreatProps.properties).toMatchObject({
      is_attending_retreat_22222222: "false",
      is_build_week_retreat_22222222: "false",
      ticket_status_retreat_22222222: "purchased",
      has_paid_base_dues_retreat_22222222: "false",
    });
    // An event sync never writes the annual properties, so it cannot overwrite the other event's values.
    expect(burnProps.properties).not.toHaveProperty("is_attending");
    expect(retreatProps.properties).not.toHaveProperty("is_attending_burn2027_11111111");
    expect(burn.calls.add.mock.calls.map(([arg]) => arg)).toEqual([
      { email: "member@example.com", segmentId: "seg-burn-ticket" },
      { email: "member@example.com", segmentId: "seg-burn-build" },
    ]);
    expect(retreat.calls.add.mock.calls.map(([arg]) => arg)).toEqual([
      { email: "member@example.com", segmentId: "seg-ret-unpaid" },
    ]);
  });

  it("keeps a member who is not in the event out of its dues, ticket and build segments", async () => {
    // A stray build-week flag on a non-participant row still keeps them out (#2374 review).
    mocks.rows = [
      participant({ participationId: null, hasPaidBaseDues: false, ticketStatus: null, isBuildWeek: true }),
    ];
    const { resend, calls } = fakeResend({});
    await syncAllContacts({
      orgId: "org",
      resend,
      scope: { year: 2027, event: BURN },
      segmentIds: {
        allMembers: "seg-all",
        unpaidDues: "seg-unpaid",
        needsTicket: "seg-ticket",
        attendingBuildWeek: "seg-build",
      },
    });
    expect(calls.add.mock.calls.map(([arg]) => arg)).toEqual([{ email: "member@example.com", segmentId: "seg-all" }]);
  });

  it("names event properties from the slug's letters and digits plus the event id", () => {
    expect(eventPropertySuffix({ id: BURN.id, slug: "Burn-2027" })).toBe("burn2027_11111111");
    const long = eventPropertySuffix({ id: RETREAT.id, slug: "a".repeat(40) });
    expect(long).toBe(`${"a".repeat(22)}_22222222`);
  });

  it("keeps every scoped property key within Resend's 50-character limit (#2374 review)", () => {
    const suffix = eventPropertySuffix({ id: RETREAT.id, slug: "a".repeat(80) });
    const keys = SCOPED_PROPERTIES.map((key) => `${key}_${suffix}`);
    expect(Math.max(...keys.map((key) => key.length))).toBe(MAX_RESEND_PROPERTY_KEY);
    expect(keys).toContain(`has_paid_base_dues_${"a".repeat(22)}_22222222`);
  });

  it("keeps a cut slug apart from a slug that spells the same text with an id (#2374 review)", () => {
    // Before, a 40-letter slug cut to 23 letters plus `_22222222` matched the short slug
    // `aaa…a_22222222` verbatim. Underscores leave the slug part now, so the last `_` delimits.
    const cut = eventPropertySuffix({ id: RETREAT.id, slug: "a".repeat(40) });
    const lookalike = eventPropertySuffix({ id: BURN.id, slug: `${"a".repeat(22)}_22222222` });
    expect(cut).not.toBe(lookalike);
    expect(lookalike).toBe(`${"a".repeat(22)}_11111111`);
  });

  it("writes an event's properties under its setup-time suffix after a slug rename (#2374 review)", async () => {
    mocks.rows = [participant({})];
    const { resend, calls } = fakeResend({});
    await syncAllContacts({
      orgId: "org",
      resend,
      scope: { year: 2027, event: { ...BURN, slug: "renamed", propertySuffix: "burn2027_11111111" } },
      segmentIds: { allMembers: "seg-all" },
    });
    const props =
      (calls.update.mock.calls[0]?.[0] as unknown as { properties: Record<string, string> } | undefined)?.properties ??
      {};
    expect(props).toHaveProperty("is_attending_burn2027_11111111");
    expect(Object.keys(props).some((key) => key.includes("renamed"))).toBe(false);
  });

  it("names event properties from the id alone when the slug has no letters or digits", () => {
    expect(eventPropertySuffix({ id: RETREAT.id, slug: "--" })).toBe("22222222");
  });
});

describe("createResendSegments", () => {
  it("reports a segment Resend created without an id as failed", async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce({ data: { id: "seg-ok" }, error: null })
      .mockResolvedValueOnce({ data: {}, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    const resend = { segments: { create } } as unknown as Resend;

    const result = await createResendSegments(resend, [
      { key: "allMembers", name: "[camp] All" },
      { key: "admins", name: "[camp] Admins" },
      { key: "unpaidDues", name: "[camp] Unpaid" },
    ]);

    expect(result).toEqual({
      segmentIds: { allMembers: "seg-ok", admins: "", unpaidDues: "" },
      failedSegments: ["[camp] Admins", "[camp] Unpaid"],
    });
  });
});
