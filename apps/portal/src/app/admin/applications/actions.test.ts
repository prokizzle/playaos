import { beforeEach, describe, expect, it, vi } from "vitest";

// Load the real pure predicate without initializing unrelated query modules against this legacy schema mock.
vi.mock("@playa-os/db/queries", () => import("../../../../../../packages/db/src/queries/member-name-search"));

vi.mock("@playa-os/portal-data/email/reply-routing", () => ({
  getOrgApplicationReplyAddress: vi.fn().mockResolvedValue(null),
}));

/**
 * Tier 1 coverage (PLA-211): applications are the membership lifecycle. This
 * file covers the status transitions (approve/reject/waitlist — delegated to
 * `transitionApplicationForOrg`, whose capacity + validation outcomes the action
 * must surface), the org-scoped list read, and the validation-heavy manual
 * scheduler. Drizzle conditions are mocked into inspectable objects so the
 * org predicates on the reads are asserted, not assumed.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  values?: unknown[];
  strings?: readonly string[];
  conditions?: Condition[];
}

const h = vi.hoisted(() => {
  const state = {
    selectRows: [] as unknown[][],
    leftJoinConditions: [] as unknown[],
    whereConditions: [] as unknown[],
    profileFindFirst: vi.fn(),
    applicationFindFirst: vi.fn(),
    applicationWheres: [] as unknown[],
    bookingFindFirst: vi.fn(),
    bookingLinkFindFirst: vi.fn(),
    interviewerFindFirst: vi.fn(),
    insertValues: vi.fn(),
    updateWhere: [] as unknown[],
  };

  function selectChain(rows: unknown[]) {
    const chain: Record<string, unknown> = {};
    chain.from = () => chain;
    chain.leftJoin = (_table: unknown, cond: unknown) => {
      state.leftJoinConditions.push(cond);
      return chain;
    };
    chain.where = (cond: unknown) => {
      state.whereConditions.push(cond);
      return chain;
    };
    chain.orderBy = () => chain;
    // biome-ignore lint/suspicious/noThenProperty: intentional thenable stub
    chain.then = (onfulfilled: unknown, onrejected: unknown) =>
      Promise.resolve(rows).then(onfulfilled as never, onrejected as never);
    return chain;
  }

  return {
    state,
    selectChain,
    mockSelect: vi.fn(() => selectChain(state.selectRows.shift() ?? [])),
    mockRequireAdminContext: vi.fn(),
    mockTransition: vi.fn(),
    mockApprovedCount: vi.fn(),
    mockCapacity: vi.fn(),
    mockGetOrgName: vi.fn().mockResolvedValue("Test Camp"),
    mockSendEmail: vi.fn().mockResolvedValue(undefined),
    mockSendPush: vi.fn(() => Promise.resolve()),
    mockSyncContacts: vi.fn().mockResolvedValue(undefined),
    mockHasCampaigns: vi.fn().mockResolvedValue(false),
    mockEmit: vi.fn().mockResolvedValue(undefined),
    mockTrack: vi.fn().mockResolvedValue(undefined),
    mockCreateBooking: vi.fn(),
    mockInvalidateApps: vi.fn(),
    mockInvalidateDetail: vi.fn(),
  };
});

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  or: (...conditions: Condition[]): Condition => ({ type: "or", conditions }),
  inArray: (left: unknown, values: unknown[]): Condition => ({ type: "inArray", left, values }),
  isNull: (left: unknown): Condition => ({ type: "isNull", left }),
  isNotNull: (left: unknown): Condition => ({ type: "isNotNull", left }),
  desc: (left: unknown): Condition => ({ type: "desc", left }),
  sql: Object.assign(
    (strings: readonly string[], ...values: unknown[]): Condition => ({ type: "sql", strings, values }),
    {
      raw: (v: string) => v,
    },
  ),
}));

vi.mock("drizzle-orm/pg-core", () => ({
  alias: (table: { __table: string }, name: string) => ({ __table: `${table.__table}:${name}` }),
}));

const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string | symbol) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            { __table: prop },
            { get: (_t, col: string | symbol) => (col === "__table" ? prop : `${prop}.${String(col)}`) },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: h.mockSelect,
    query: {
      profiles: { findFirst: h.state.profileFindFirst },
      applications: {
        findFirst: (args: { where: unknown }) => {
          h.state.applicationWheres.push(args.where);
          return h.state.applicationFindFirst(args);
        },
      },
      interviewBookings: { findFirst: h.state.bookingFindFirst },
      bookingLinks: { findFirst: h.state.bookingLinkFindFirst },
      interviewers: { findFirst: h.state.interviewerFindFirst },
    },
    insert: () => ({ values: h.state.insertValues }),
    update: () => ({
      set: () => ({
        where: (cond: unknown) => {
          h.state.updateWhere.push(cond);
          return Promise.resolve(undefined);
        },
      }),
    }),
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@playa-os/portal-data/applications/transition", () => ({ transitionApplicationForOrg: h.mockTransition }));
vi.mock("@playa-os/portal-data/applications/event-waitlist", () => ({ waitlistApplicantForEvent: vi.fn() }));
vi.mock("@playa-os/portal-data/applications/capacity", () => ({
  getApprovedApplicationCount: h.mockApprovedCount,
  getApplicationCapacityForOrg: h.mockCapacity,
}));
vi.mock("@playa-os/portal-data/applications/application-scope", () => ({
  // Shaped like the drizzle-orm mock's eq so the org-scope assertions can read its bound value.
  applicationScopeCondition: vi.fn((orgId: string) => ({ type: "eq", left: "applications.org_id", right: orgId })),
}));
vi.mock("@/lib/request-event-scope", () => ({
  resolveRenderedEventScope: vi.fn().mockResolvedValue({ kind: "annual", year: 2026 }),
}));
vi.mock("@playa-os/portal-data/config/org-branding", () => ({ getOrgName: h.mockGetOrgName }));
vi.mock("@playa-os/portal-data/config/camp", () => ({ getCampBranding: () => ({ inboundDomain: "inbound.test" }) }));
vi.mock("@playa-os/portal-data/crowded/sync", () => ({ syncMembersToContacts: h.mockSyncContacts }));
vi.mock("@playa-os/portal-data/email/providers/campaigns", () => ({ hasCampaignsIntegration: h.mockHasCampaigns }));
vi.mock("@playa-os/portal-data/analytics/destinations/brevo", () => ({ sendBrevoEvent: vi.fn() }));
vi.mock("@playa-os/portal-data/analytics", () => ({
  track: h.mockTrack,
  EVENTS: new Proxy({}, { get: (_t, k) => String(k) }),
}));
vi.mock("@playa-os/portal-data/notifications/push", () => ({ sendPush: h.mockSendPush, pushNoop: () => undefined }));
vi.mock("@playa-os/portal-data/scheduling/booking", () => ({
  createInterviewBooking: h.mockCreateBooking,
}));
vi.mock("@playa-os/portal-data/webhooks/emit", () => ({ emitApplicationStatusChanged: h.mockEmit }));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminApplications: h.mockInvalidateApps, adminApplicationDetail: h.mockInvalidateDetail },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));
vi.mock("@playa-os/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/shared")>()),
  orgOrigin: (slug: string) => `https://${slug}.test`,
}));
vi.mock("./notifications", () => ({ sendApplicantStatusEmail: h.mockSendEmail }));

import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import {
  approveApplication,
  getApplications,
  rejectApplication,
  scheduleInterviewManually,
  waitlistApplication,
} from "./actions";

function boundValues(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and" || c.type === "or") for (const sub of c.conditions ?? []) boundValues(sub, out);
  else if (c.type === "eq") out.push(c.right);
  return out;
}

const CTX = { orgId: "org-1", orgSlug: "camp", profileId: "admin-1", userId: "admin-1", role: "admin" };

beforeEach(() => {
  vi.clearAllMocks();
  h.state.selectRows.length = 0;
  h.state.leftJoinConditions.length = 0;
  h.state.whereConditions.length = 0;
  h.state.applicationWheres.length = 0;
  h.state.updateWhere.length = 0;
  h.mockRequireAdminContext.mockResolvedValue(CTX);
  h.mockGetOrgName.mockResolvedValue("Test Camp");
  h.mockSendPush.mockResolvedValue(undefined);
  h.mockHasCampaigns.mockResolvedValue(false);
  h.mockTrack.mockResolvedValue(undefined);
  // Default: an org with no Crowded integration, so approval needs no contact sync.
  h.state.selectRows.push([{ financialProvider: "stripe", crowdedChapterId: null, crowdedStatus: null }]);
});

describe("getApplications", () => {
  it("scopes the query (and both profile joins) to the session org", async () => {
    h.state.selectRows.length = 0;
    h.state.selectRows.push([
      {
        application: { id: "a-1", status: "pending" },
        profile: { id: "p-1", name: "Ada", email: "ada@e.com" },
        referred_by: { id: null, name: null },
      },
    ]);

    const rows = await getApplications("annual:2026", "all");

    expect(rows).toHaveLength(1);
    expect(boundValues(h.state.whereConditions[0])).toContain("org-1");
    expect(boundValues(h.state.leftJoinConditions[0])).toContain("org-1");
    expect(boundValues(h.state.leftJoinConditions[1])).toContain("org-1");
  });
});

describe("approveApplication", () => {
  it("surfaces the capacity gate without emailing", async () => {
    h.mockTransition.mockResolvedValue({ ok: false, code: "capacity", error: "Camp is full" });

    const result = await approveApplication("a-1");

    expect(result).toEqual({ error: "Camp is full", capacityReached: true });
    expect(h.mockSendEmail).not.toHaveBeenCalled();
  });

  it("surfaces a denied transition without emailing", async () => {
    h.mockTransition.mockResolvedValue({ ok: false, error: "Invalid transition" });

    const result = await approveApplication("a-1");

    expect(result).toEqual({ error: "Invalid transition" });
    expect(h.mockSendEmail).not.toHaveBeenCalled();
  });

  it("scopes the transition to the session org and emails the approved member", async () => {
    h.mockTransition.mockResolvedValue({
      ok: true,
      value: {
        userId: "p-1",
        profileEmail: "ada@e.com",
        profileName: "Ada Lovelace",
        previousStatus: "pending",
      },
    });

    const result = await approveApplication("a-1");

    expect(result).toEqual({ success: true });
    expect(h.mockTransition).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", applicationId: "a-1", to: "approved" }),
    );
    expect(h.mockSendEmail).toHaveBeenCalledOnce();
    expect(h.mockInvalidateApps).toHaveBeenCalledOnce();
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    await expect(approveApplication("a-1")).rejects.toThrow(ForbiddenError);
    expect(h.mockTransition).not.toHaveBeenCalled();
  });
});

describe("rejectApplication", () => {
  it("scopes the transition to the org and emails the applicant", async () => {
    h.mockTransition.mockResolvedValue({
      ok: true,
      value: { userId: "p-1", profileEmail: "ada@e.com", profileName: "Ada", previousStatus: "pending" },
    });

    const result = await rejectApplication("a-1", "no room");

    expect(result).toEqual({ success: true });
    expect(h.mockTransition).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", to: "rejected", reason: "no room" }),
    );
    expect(h.mockSendEmail).toHaveBeenCalledOnce();
  });

  it("surfaces a denied transition", async () => {
    h.mockTransition.mockResolvedValue({ ok: false, error: "Cannot reject" });
    await expect(rejectApplication("a-1", "x")).resolves.toEqual({ error: "Cannot reject" });
  });
});

describe("waitlistApplication", () => {
  it("scopes the transition to the org", async () => {
    h.mockTransition.mockResolvedValue({
      ok: true,
      value: { userId: "p-1", profileEmail: null, profileName: null, previousStatus: "pending" },
    });

    const result = await waitlistApplication("a-1", "later");

    expect(result).toEqual({ success: true });
    expect(h.mockTransition).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1", to: "waitlisted" }));
    // No email on file → no send.
    expect(h.mockSendEmail).not.toHaveBeenCalled();
  });
});

describe("scheduleInterviewManually", () => {
  const valid = {
    interviewerId: "i-1",
    startsAt: "2026-09-01T10:00:00.000Z",
    endsAt: "2026-09-01T10:30:00.000Z",
    timezone: "UTC",
  };

  it("rejects a missing field", async () => {
    const result = await scheduleInterviewManually("a-1", { ...valid, startsAt: "" });
    expect(result).toEqual({ error: "Missing required fields" });
  });

  it("rejects an empty timezone before creating a booking", async () => {
    const result = await scheduleInterviewManually("a-1", { ...valid, timezone: "" });
    expect(result).toEqual({ error: "Missing required fields" });
    expect(h.mockCreateBooking).not.toHaveBeenCalled();
  });

  it("rejects a whitespace-only timezone", async () => {
    const result = await scheduleInterviewManually("a-1", { ...valid, timezone: "   " });
    expect(result).toEqual({ error: "Missing required fields" });
  });

  it("rejects an invalid IANA timezone before any database work", async () => {
    const result = await scheduleInterviewManually("a-1", { ...valid, timezone: "Not/AZone" });
    expect(result).toEqual({ error: "Invalid timezone" });
    expect(h.state.applicationFindFirst).not.toHaveBeenCalled();
    expect(h.mockCreateBooking).not.toHaveBeenCalled();
  });

  it("accepts a valid IANA zone padded with whitespace and passes the trimmed value to the booking", async () => {
    h.state.applicationFindFirst.mockResolvedValue({ id: "a-1", userId: "p-1", status: "invite_sent" });
    h.state.bookingLinkFindFirst.mockResolvedValue({ id: "bl-1" });
    h.state.profileFindFirst.mockResolvedValue({ name: "Ada", email: "ada@e.com" });
    h.state.interviewerFindFirst.mockResolvedValue({ id: "i-1", isActive: true });
    h.mockCreateBooking.mockResolvedValue({ success: true, data: { bookingId: "bk-1" } });

    const result = await scheduleInterviewManually("a-1", { ...valid, timezone: "  UTC  " });

    expect(result).toEqual({ success: true, bookingId: "bk-1" });
    // The booking must receive the normalized value, not the padded input.
    expect(h.mockCreateBooking).toHaveBeenCalledWith(expect.objectContaining({ candidateTimezone: "UTC" }));
  });

  it("rejects an invalid date", async () => {
    const result = await scheduleInterviewManually("a-1", { ...valid, startsAt: "nope" });
    expect(result).toEqual({ error: "Invalid date/time" });
  });

  it("rejects an end before start", async () => {
    const result = await scheduleInterviewManually("a-1", { ...valid, endsAt: "2026-09-01T09:00:00.000Z" });
    expect(result).toEqual({ error: "End time must be after start time" });
  });

  it("rejects an application outside the org and scopes the lookup to the org", async () => {
    h.state.applicationFindFirst.mockResolvedValue(null);
    const result = await scheduleInterviewManually("foreign", valid);
    expect(result).toEqual({ error: "Application not found" });
    expect(boundValues(h.state.applicationWheres[0])).toEqual(expect.arrayContaining(["foreign", "org-1"]));
  });

  it("refuses to schedule a pending application (invite first)", async () => {
    h.state.applicationFindFirst.mockResolvedValue({ id: "a-1", userId: "p-1", status: "pending" });
    const result = await scheduleInterviewManually("a-1", valid);
    expect(result).toEqual({ error: "Send the vibe check invite first, then schedule manually" });
  });

  it("schedules for an invited application and audits it", async () => {
    h.state.applicationFindFirst.mockResolvedValue({ id: "a-1", userId: "p-1", status: "invite_sent" });
    h.state.bookingLinkFindFirst.mockResolvedValue({ id: "bl-1" });
    h.state.profileFindFirst.mockResolvedValue({ name: "Ada", email: "ada@e.com" });
    h.state.interviewerFindFirst.mockResolvedValue({ id: "i-1", isActive: true });
    h.mockCreateBooking.mockResolvedValue({ success: true, data: { bookingId: "bk-1" } });

    const result = await scheduleInterviewManually("a-1", valid);

    expect(result).toEqual({ success: true, bookingId: "bk-1" });
    expect(h.state.insertValues).toHaveBeenCalledOnce();
    expect(h.mockInvalidateDetail).toHaveBeenCalledWith("a-1");
  });
});
