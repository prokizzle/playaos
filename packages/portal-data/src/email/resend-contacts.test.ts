import type { Resend } from "resend";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rows: [] as unknown[] }));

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
vi.mock("../queries/active-year", () => ({ getActiveCampYear: async () => 2027 }));
vi.mock("./resend-client", () => ({
  enqueueResend: <T>(fn: () => Promise<T>) => fn(),
  getResend: vi.fn(),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { syncAllContacts } from "./resend-contacts";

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
    add: vi.fn(async () => ({ data: {}, error: null })),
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

beforeEach(() => {
  mocks.rows = [];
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

  it("stops at the deadline and reports a partial run", async () => {
    mocks.rows = [member({})];
    const { resend, calls } = fakeResend({});
    const result = await syncAllContacts({ orgId: "org", resend, segmentIds: {}, deadlineAt: Date.now() - 1 });
    expect(result).toEqual({ synced: 0, failed: 0, partial: true, resumeAfter: null, removalDone: true });
    expect(calls.update).not.toHaveBeenCalled();
  });

  it("counts a failing contact without aborting the rest", async () => {
    mocks.rows = [member({ id: "a", email: "a@example.com" }), member({ id: "b", email: "b@example.com" })];
    const { resend, calls } = fakeResend({});
    calls.update.mockResolvedValueOnce({ data: null, error: { statusCode: 500, message: "boom" } });
    const result = await syncAllContacts({ orgId: "org", resend, segmentIds: {} });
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
      const result = await syncAllContacts({ orgId: "org", resend, segmentIds: {}, deadlineAt });
      expect(result).toEqual({ synced: 1, failed: 0, partial: true, resumeAfter: ids[0], removalDone: true });
      expect(calls.update.mock.calls.map(([arg]) => arg.email)).toEqual(["m0@example.com"]);
    });

    it("continues after the cursor instead of starting over, then reports complete", async () => {
      mocks.rows = rows();
      const { resend, calls } = fakeResend({});
      const deadlineAt = deadlineAfter(calls, 1);
      const second = await syncAllContacts({ orgId: "org", resend, segmentIds: {}, deadlineAt, after: ids[0] });
      expect(second).toEqual({ synced: 1, failed: 0, partial: true, resumeAfter: ids[1], removalDone: true });
      expect(calls.update.mock.calls.map(([arg]) => arg.email)).toEqual(["m1@example.com"]);

      vi.restoreAllMocks();
      const fresh = fakeResend({});
      const final = await syncAllContacts({ orgId: "org", resend: fresh.resend, segmentIds: {}, after: ids[1] });
      expect(final).toEqual({ synced: 1, failed: 0, partial: false, resumeAfter: null, removalDone: true });
      expect(fresh.calls.update.mock.calls.map(([arg]) => arg.email)).toEqual(["m2@example.com"]);
    });

    it("keeps the incoming cursor when the deadline hits before any contact", async () => {
      mocks.rows = rows();
      const { resend, calls } = fakeResend({});
      const result = await syncAllContacts({
        orgId: "org",
        resend,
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
