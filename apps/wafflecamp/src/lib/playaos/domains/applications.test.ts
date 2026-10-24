import { type ApplicationAdmin as ApiApplicationAdmin, ApiClientError, type PlayaOSClient } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createServiceClient } from "@/lib/supabase/server";

import { buildApplicationsDomain } from "./applications";

vi.mock("@/lib/supabase/server", () => ({ createServiceClient: vi.fn() }));

const mockedCreateServiceClient = vi.mocked(createServiceClient);

const API_APPLICATION: ApiApplicationAdmin = {
  id: "app-1",
  userId: "user-1",
  orgId: "org-1",
  status: "pending",
  year: 2026,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  email: "ada@example.com",
  firstName: "Ada",
  lastName: "Lovelace",
  whyJoin: "To build",
  burningManBefore: false,
  assignedInterviewerId: "interviewer-1",
  phone: "+15550001111",
  birthday: "1990-05-01",
  referrer: { id: "ref-1", name: "Grace Hopper" },
  socials: "@ada",
  interviewerNotes: [{ interviewer: "Grace", date: "2026-05-01", note: "Strong" }],
  interviewRedFlags: [{ flag: "Timing", logged_by: "Grace", logged_at: "2026-05-01" }],
  tags: ["veteran"],
  referredByUserId: "ref-1",
  reviewedAt: null,
};

const NORMALIZED = {
  id: "app-1",
  status: "pending",
  why_join: "To build",
  burning_man_before: false,
  assigned_interviewer_id: "interviewer-1",
  interviewer_notes: [],
  created_at: "2026-01-01T00:00:00.000Z",
  profile: { id: "user-1", name: "Ada Lovelace", email: "ada@example.com", phone: "+15550001111" },
  referred_by: { id: "ref-1", name: "Grace Hopper" },
};

function fakeListClient(
  list: (params?: unknown) => Promise<{ data: ApiApplicationAdmin[]; nextCursor: string | null }>,
): () => PlayaOSClient {
  return () => ({ admin: { applications: { list } } }) as unknown as PlayaOSClient;
}

function fakeCapacityClient(
  capacity: (params?: unknown) => Promise<{ current: number; limit: number; atCapacity: boolean }>,
): () => PlayaOSClient {
  return () => ({ admin: { applications: { capacity } } }) as unknown as PlayaOSClient;
}

function fakeDetailClient(getDetail: (id: string) => Promise<ApiApplicationAdmin>): () => PlayaOSClient {
  return () => ({ admin: { applications: { getDetail } } }) as unknown as PlayaOSClient;
}

/** Thenable query chain: builder methods return itself; `await` yields `{ data, error }`. */
function chainable(result: { data?: unknown; error?: unknown; count?: number | null }) {
  const obj: Record<string, unknown> = {
    // biome-ignore lint/suspicious/noThenProperty: the Supabase query builder is awaited directly
    then: (resolve: (v: unknown) => void) => resolve(result),
  };
  for (const method of ["select", "eq", "not", "is", "order", "single"]) {
    obj[method] = vi.fn(() => obj);
  }
  return obj;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("applications domain — playaos backend (PLA-1322/1328)", () => {
  it("maps the admin list onto the snake_case row the page consumes", async () => {
    const list = vi.fn().mockResolvedValue({ data: [API_APPLICATION], nextCursor: null });
    const domain = buildApplicationsDomain(fakeListClient(list), "playaos");

    const rows = await domain.listAdmin({ status: "pending", search: "ada" });

    expect(rows).toEqual([NORMALIZED]);
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ status: "pending", q: "ada", limit: 100, year: expect.any(Number) }),
    );
  });

  it("drops the `all` status and boolean filters that are unset", async () => {
    const list = vi.fn().mockResolvedValue({ data: [], nextCursor: null });
    const domain = buildApplicationsDomain(fakeListClient(list), "playaos");

    await domain.listAdmin({ status: "all" });

    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ status: undefined, virginBurner: undefined, hasReferral: undefined }),
    );
  });

  it("passes boolean filters as the API's `true`/`false` strings", async () => {
    const list = vi.fn().mockResolvedValue({ data: [], nextCursor: null });
    const domain = buildApplicationsDomain(fakeListClient(list), "playaos");

    await domain.listAdmin({ virginBurner: true, hasReferral: false });

    expect(list).toHaveBeenCalledWith(expect.objectContaining({ virginBurner: "true", hasReferral: "false" }));
  });

  it("follows the cursor until the last page", async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce({ data: [API_APPLICATION], nextCursor: "next" })
      .mockResolvedValueOnce({ data: [{ ...API_APPLICATION, id: "app-2" }], nextCursor: null });
    const domain = buildApplicationsDomain(fakeListClient(list), "playaos");

    const rows = await domain.listAdmin();

    expect(rows.map((r) => r.id)).toEqual(["app-1", "app-2"]);
    expect(list).toHaveBeenNthCalledWith(2, expect.objectContaining({ cursor: "next" }));
  });

  it("returns the capacity read", async () => {
    const capacity = vi.fn().mockResolvedValue({ current: 7, limit: 10, atCapacity: false });
    const domain = buildApplicationsDomain(fakeCapacityClient(capacity), "playaos");

    await expect(domain.capacity()).resolves.toEqual({ current: 7, limit: 10, atCapacity: false });
  });

  it("maps the admin detail onto the snake_case row the page consumes", async () => {
    const getDetail = vi.fn().mockResolvedValue(API_APPLICATION);
    const domain = buildApplicationsDomain(fakeDetailClient(getDetail), "playaos");

    const detail = await domain.getById("app-1");

    expect(getDetail).toHaveBeenCalledWith("app-1");
    expect(detail).toMatchObject({
      id: "app-1",
      user_id: "user-1",
      why_join: "To build",
      assigned_interviewer_id: "interviewer-1",
      socials: "@ada",
      birthday: "1990-05-01",
      interviewer_notes: [{ interviewer: "Grace", date: "2026-05-01", note: "Strong" }],
      interview_red_flags: [{ flag: "Timing", logged_by: "Grace", logged_at: "2026-05-01" }],
      profile: {
        id: "user-1",
        name: "Ada Lovelace",
        email: "ada@example.com",
        phone: "+15550001111",
        birthday: "1990-05-01",
      },
      referred_by: { id: "ref-1", name: "Grace Hopper" },
    });
  });

  it("returns null when the detail is not found", async () => {
    const getDetail = vi.fn().mockRejectedValue(new ApiClientError(404, "not_found", "no such application"));
    const domain = buildApplicationsDomain(fakeDetailClient(getDetail), "playaos");

    await expect(domain.getById("missing")).resolves.toBeNull();
  });
});

describe("applications domain — legacy backend", () => {
  function stubServiceClient(result: { data?: unknown; error?: unknown; count?: number | null }) {
    const chain = chainable(result);
    mockedCreateServiceClient.mockReturnValue({ from: vi.fn(() => chain) } as never);
    return chain;
  }

  it("returns the detail row on a successful single read", async () => {
    const row = { id: "app-1", status: "pending", profile: { id: "user-1", birthday: "1990-05-01" } };
    stubServiceClient({ data: row, error: null });
    const domain = buildApplicationsDomain(() => ({}) as PlayaOSClient, "legacy");

    await expect(domain.getById("app-1")).resolves.toEqual(row);
  });

  it("returns null when the detail read finds no row", async () => {
    stubServiceClient({ data: null, error: { message: "no rows" } });
    const domain = buildApplicationsDomain(() => ({}) as PlayaOSClient, "legacy");

    await expect(domain.getById("missing")).resolves.toBeNull();
  });

  it("returns the raw rows and filters search client-side", async () => {
    stubServiceClient({
      data: [
        { id: "app-1", status: "pending", profile: { name: "Ada", email: "ada@example.com" } },
        { id: "app-2", status: "pending", profile: { name: "Other", email: "other@example.com" } },
      ],
      error: null,
    });
    const domain = buildApplicationsDomain(() => ({}) as PlayaOSClient, "legacy");

    const rows = await domain.listAdmin({ search: "ada" });

    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe("app-1");
  });

  it("keeps legacy query errors as failures rather than successful empty reloads", async () => {
    stubServiceClient({ data: null, error: { message: "boom" } });
    const domain = buildApplicationsDomain(() => ({}) as PlayaOSClient, "legacy");

    await expect(domain.listAdmin()).rejects.toThrow("Applications could not be loaded.");
  });

  it("returns zeros when the camp capacity is unset", async () => {
    vi.stubEnv("CAMP_CAPACITY", "");
    const domain = buildApplicationsDomain(() => ({}) as PlayaOSClient, "legacy");

    await expect(domain.capacity()).resolves.toEqual({ atCapacity: false, current: 0, limit: 0 });
    vi.unstubAllEnvs();
  });

  it("counts approved applications against the cap", async () => {
    vi.stubEnv("CAMP_CAPACITY", "3");
    stubServiceClient({ count: 3, error: null });
    const domain = buildApplicationsDomain(() => ({}) as PlayaOSClient, "legacy");

    await expect(domain.capacity()).resolves.toEqual({ atCapacity: true, current: 3, limit: 3 });
    vi.unstubAllEnvs();
  });

  it("uses 0 when the count is null", async () => {
    vi.stubEnv("CAMP_CAPACITY", "3");
    stubServiceClient({ count: null, error: null });
    const domain = buildApplicationsDomain(() => ({}) as PlayaOSClient, "legacy");

    await expect(domain.capacity()).resolves.toEqual({ atCapacity: false, current: 0, limit: 3 });
    vi.unstubAllEnvs();
  });

  it("throws when the approved-count read fails", async () => {
    vi.stubEnv("CAMP_CAPACITY", "3");
    stubServiceClient({ count: null, error: { message: "Count failed" } });
    const domain = buildApplicationsDomain(() => ({}) as PlayaOSClient, "legacy");

    await expect(domain.capacity()).rejects.toThrow("Failed to get approved count: Count failed");
    vi.unstubAllEnvs();
  });
});

describe("application workflow — PlayaOS", () => {
  it("forwards workflow commands once and leaves actor identity to bound member token", async () => {
    const workflow = vi.fn().mockResolvedValue({ applicationId: "app-1" });
    const domain = buildApplicationsDomain(
      () => ({ admin: { applications: { workflow } } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await domain.workflow(
      "app-1",
      { action: "transition", to: "approved", activateMemberOnApproval: true },
      "legacy-actor",
    );
    await domain.workflow("app-1", { action: "referrer", referrerUserId: null }, "legacy-actor");
    expect(workflow).toHaveBeenNthCalledWith(1, "app-1", {
      action: "transition",
      to: "approved",
      activateMemberOnApproval: true,
    });
    expect(workflow).toHaveBeenNthCalledWith(2, "app-1", { action: "referrer", referrerUserId: null });
  });

  it("propagates API failures without falling back to legacy writes", async () => {
    const workflow = vi.fn().mockRejectedValue(new Error("Email delivery failed"));
    const domain = buildApplicationsDomain(
      () => ({ admin: { applications: { workflow } } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await expect(domain.workflow("app-1", { action: "invite" }, "actor")).rejects.toThrow("Email delivery failed");
  });
});

describe("application communication and workflow options — PlayaOS", () => {
  it("maps API timeline fields and forwards authored messages without local email or DB", async () => {
    const activity = vi.fn().mockResolvedValue({
      data: [
        {
          id: "message-1",
          type: "message",
          timestamp: "2026-01-01T00:00:00Z",
          fromEmail: "admin@example.com",
          actorName: "Admin",
          subject: "Hello",
          body: "Welcome",
        },
      ],
    });
    const sendMessage = vi.fn().mockResolvedValue({ success: true });
    const domain = buildApplicationsDomain(
      () => ({ admin: { applications: { activity, sendMessage } } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await expect(domain.activity("app-1")).resolves.toEqual([
      {
        id: "message-1",
        type: "message",
        timestamp: "2026-01-01T00:00:00Z",
        from_email: "admin@example.com",
        actor_name: "Admin",
        subject: "Hello",
        body: "Welcome",
      },
    ]);
    await expect(domain.sendMessage("app-1", "Hello", "Welcome", "legacy-admin")).resolves.toEqual({ success: true });
    expect(sendMessage).toHaveBeenCalledWith("app-1", { subject: "Hello", body: "Welcome" });
  });

  it("keeps message send failures in existing error shape", async () => {
    const sendMessage = vi.fn().mockRejectedValue(new ApiClientError(400, "VALIDATION", "Applicant email not found"));
    const domain = buildApplicationsDomain(
      () => ({ admin: { applications: { sendMessage } } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await expect(domain.sendMessage("app-1", "Hello", "Welcome", "admin")).resolves.toEqual({
      error: "Applicant email not found",
    });
  });

  it("maps interviewer workload and passes referrer exclusion to API", async () => {
    const workflowOptions = vi.fn().mockResolvedValue({
      admins: [{ id: "admin", name: "Admin" }],
      workload: [
        {
          interviewerId: "admin",
          interviewerName: "Admin",
          pendingInterviews: 2,
          completedInterviews: 3,
          totalAssigned: 5,
          lastAssignedAt: null,
        },
      ],
      referrers: [{ id: "member", displayName: "Member" }],
    });
    const domain = buildApplicationsDomain(
      () => ({ admin: { applications: { workflowOptions } } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await expect(domain.adminUsers()).resolves.toEqual([{ id: "admin", name: "Admin" }]);
    await expect(domain.interviewerWorkload()).resolves.toEqual([
      {
        interviewer_id: "admin",
        interviewer_name: "Admin",
        pending_interviews: 2,
        completed_interviews: 3,
        total_assigned: 5,
        last_assigned_at: null,
      },
    ]);
    await expect(domain.searchReferrers("Me", "applicant")).resolves.toEqual([{ id: "member", displayName: "Member" }]);
    expect(workflowOptions).toHaveBeenLastCalledWith({ q: "Me", excludeUserId: "applicant" });
  });
});

describe("admin queue capability boundary", () => {
  it("passes API capability metadata through without deriving permissions in the host", async () => {
    const workflowCapabilities: NonNullable<ApiApplicationAdmin["workflowCapabilities"]> = {
      transitions: [{ to: "approved", enabled: false, reason: "Capacity reached" }],
      invite: { enabled: false, reason: "Interview unavailable" },
      interviewNote: { enabled: true },
      annotations: { notes: true, tags: true, scores: true },
    };
    const domain = buildApplicationsDomain(
      fakeListClient(
        vi.fn().mockResolvedValue({ data: [{ ...API_APPLICATION, workflowCapabilities }], nextCursor: null }),
      ),
      "playaos",
    );
    expect((await domain.listAdmin())[0].workflowCapabilities).toEqual(workflowCapabilities);
  });
  it("keeps an older API without capabilities read-only even when its status previously enabled actions", async () => {
    const domain = buildApplicationsDomain(
      fakeListClient(
        vi.fn().mockResolvedValue({ data: [{ ...API_APPLICATION, status: "invite_sent" }], nextCursor: null }),
      ),
      "playaos",
    );
    expect((await domain.listAdmin())[0].workflowCapabilities).toBeUndefined();
  });
  it("adapts historical action affordances only on the explicitly selected legacy backend", async () => {
    const chain = chainable({
      data: [
        {
          id: "legacy",
          status: "invite_sent",
          assigned_interviewer_id: "interviewer",
          profile: { name: "Ada", email: "ada@example.test" },
        },
      ],
      error: null,
    });
    mockedCreateServiceClient.mockReturnValue({ from: vi.fn(() => chain) } as never);
    const domain = buildApplicationsDomain(() => ({}) as PlayaOSClient, "legacy");
    expect((await domain.listAdmin())[0].workflowCapabilities).toMatchObject({
      transitions: [
        { to: "approved", enabled: true },
        { to: "rejected", enabled: true },
      ],
      invite: { enabled: true },
      interviewNote: { enabled: true },
    });
  });
});
