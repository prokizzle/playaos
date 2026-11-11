import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Mobile application submit had no route-level tests after PLA-1102 scoped referral
 * lookup to eligible roles via findEligibleReferrerByCode. The DB helper is covered,
 * but this HTTP adapter is what WaffleCamp hits — duplicate-year guard, validation,
 * and referredByUserId wiring need to stay wired.
 */

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

const mockFindEligibleReferrerByCode = vi.fn();
vi.mock("@playa-os/db", () => ({
  findEligibleReferrerByCode: (...args: unknown[]) => mockFindEligibleReferrerByCode(...args),
}));

const mockAppFindFirst = vi.fn();
const mockProfileFindFirst = vi.fn();
const mockProfileUpdateWhere = vi.fn().mockResolvedValue(undefined);
const mockUpdateReturning = vi.fn().mockResolvedValue([{ id: "app-draft-1" }]);
const mockProfileSet = vi.fn();
const mockTransaction = vi.fn();
const mockInsertValues = vi.fn();
const mockInsertReturning = vi.fn();

vi.mock("@playa-os/db/client", () => {
  const client = {
    select: () => ({
      from: () => ({
        where: (...args: unknown[]) => ({
          for: () => ({
            limit: async () => {
              const profile = await mockProfileFindFirst(...args);
              return profile ? [profile] : [];
            },
          }),
        }),
      }),
    }),
    query: {
      applications: { findFirst: (...args: unknown[]) => mockAppFindFirst(...args) },
      profiles: { findFirst: (...args: unknown[]) => mockProfileFindFirst(...args) },
    },
    update: () => ({
      set: (data: unknown) => {
        mockProfileSet(data);
        return {
          where: (...args: unknown[]) => {
            mockProfileUpdateWhere(...args);
            return {
              returning: (...args: unknown[]) => mockUpdateReturning(...args),
            };
          },
        };
      },
    }),
    insert: () => ({
      values: (row: unknown) => {
        mockInsertValues(row);
        return {
          returning: (...args: unknown[]) => mockInsertReturning(...args),
        };
      },
    }),
  };
  return {
    dbAdmin: {
      ...client,
      transaction: async (callback: (tx: typeof client) => Promise<unknown>) => {
        mockTransaction(client);
        return callback(client);
      },
    },
  };
});

// The org and event locks run against real rows in the RLS run (route-event.integration.test.ts).
const locks = vi.hoisted(() => ({
  calls: [] as string[],
  profiles: [] as [string, string | null][],
  eventWritable: vi.fn(),
}));
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({
  lockOrgKeyShare: async () => {
    locks.calls.push("org");
  },
}));
vi.mock("@playa-os/portal-data/applications/applicant-referrer-lock", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/portal-data/applications/applicant-referrer-lock")>()),
  lockApplicantAndReferrer: async (_tx: unknown, _orgId: string, applicantId: string, referrerId?: string) => {
    locks.calls.push("profiles");
    locks.profiles.push([applicantId, referrerId ?? null]);
    const applicant = await mockProfileFindFirst();
    return { applicant: applicant ?? null, referrerLocked: Boolean(referrerId) };
  },
}));
vi.mock("@playa-os/portal-data/org/event-writable", () => ({
  assertEventWritable: async (...args: unknown[]) => {
    locks.calls.push("event");
    return locks.eventWritable(...args);
  },
}));

const mockResolveApplicationScope = vi.fn();
vi.mock("@playa-os/portal-data/applications/application-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/portal-data/applications/application-scope")>()),
  resolveApplicationScope: (...args: unknown[]) => mockResolveApplicationScope(...args),
}));

// The portal's one configured-year source (ADR-132): the route reads it, never the clock.
const mockConfiguredCampYear = vi.fn();
vi.mock("@/lib/request-event-scope", () => ({
  configuredCampYear: (...args: unknown[]) => mockConfiguredCampYear(...args),
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { GET, POST, PATCH } = await import("./route");

const ACTIVE_YEAR = 2030;
const ANNUAL_SCOPE = { status: "resolved", year: ACTIVE_YEAR, eventId: null, eventStatus: null };
mockResolveApplicationScope.mockResolvedValue(ANNUAL_SCOPE);
mockConfiguredCampYear.mockResolvedValue(ACTIVE_YEAR);

const validApplication = {
  firstName: "River",
  lastName: "Camper",
  phone: "5551234567",
  referralCode: "FRIEND42",
  howHeard: "friend",
  burningManBefore: "no" as const,
  shelterType: "shiftpod_tent" as const,
  ticketStatus: "have_ticket" as const,
  buildAvailable: false,
  strikeAvailable: false,
  aboutYourself: "I have been dreaming about joining this camp for many years now.",
  agreesToPrinciples: true as const,
};

function makeGetRequest(): NextRequest {
  return new Request("http://localhost/api/member/application", {
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePostRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/application", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockMemberAuth(userId = "user-1", role = "member") {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: userId,
      role,
      orgId: "org-1",
      email: "member@example.com",
      supabaseUserId: "sb-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
}

describe("GET /api/member/application", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
      status: 401,
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns hasApplication false when no row exists for the active year", async () => {
    mockMemberAuth();
    mockAppFindFirst.mockResolvedValue(null);
    mockProfileFindFirst.mockResolvedValue({
      name: "River Camper",
      email: "member@example.com",
      phone: null,
      status: "registered",
      role: "member",
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.hasApplication).toBe(false);
    expect(body.application).toBeNull();
    expect(body.profile.firstName).toBe("River");
  });
});

describe("POST /api/member/application", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMemberAuth();
    mockFindEligibleReferrerByCode.mockResolvedValue({ id: "referrer-1" });
    mockAppFindFirst.mockResolvedValue(null);
    mockInsertReturning.mockResolvedValue([{ id: "app-new" }]);
    mockProfileFindFirst.mockResolvedValue({ status: "registered" });
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Unauthorized",
      status: 401,
    });

    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(401);
  });

  it("returns 400 when validation fails", async () => {
    const res = await POST(
      makePostRequest({
        ...validApplication,
        aboutYourself: "too short",
      }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/50 characters/i);
  });

  it("returns the duplicate message when an already pending member submits again", async () => {
    mockProfileFindFirst.mockResolvedValue({ status: "pending" });
    mockAppFindFirst.mockResolvedValue({ id: "app-existing", status: "pending" });

    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/already submitted/i);
    // The referrer is resolved before the transaction (to lock it), but never re-checked or stored.
    expect(mockFindEligibleReferrerByCode).toHaveBeenCalledTimes(1);
  });

  it("updates an existing draft application through the update().returning() path", async () => {
    mockAppFindFirst.mockResolvedValue({ id: "app-draft", status: "draft" });
    mockUpdateReturning.mockResolvedValue([{ id: "app-draft-1" }]);

    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.applicationId).toBe("app-draft-1");

    expect(mockProfileUpdateWhere).toHaveBeenCalled();
    expect(mockUpdateReturning).toHaveBeenCalled();
  });

  it("refuses submission when an administrator changed the draft before its update", async () => {
    mockAppFindFirst.mockResolvedValue({ id: "draft", status: "draft" });
    mockUpdateReturning.mockResolvedValueOnce([]);
    const response = await POST(makePostRequest(validApplication));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "Cannot modify a submitted application" });
    expect(mockProfileSet).not.toHaveBeenCalledWith({ status: "pending" });
  });

  it("resolves referral codes through findEligibleReferrerByCode and stores referredByUserId", async () => {
    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.applicationId).toBe("app-new");

    expect(mockFindEligibleReferrerByCode).toHaveBeenCalledWith("org-1", "FRIEND42", expect.any(Object));
    const inserted = mockInsertValues.mock.calls[0]?.[0] as { referredByUserId?: string; year?: number };
    expect(inserted?.referredByUserId).toBe("referrer-1");
    expect(inserted?.year).toBe(ACTIVE_YEAR);
  });

  it("stores null referredByUserId when the code does not match an eligible referrer", async () => {
    mockFindEligibleReferrerByCode.mockResolvedValue(null);

    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(200);

    const inserted = mockInsertValues.mock.calls[0]?.[0] as { referredByUserId?: string | null };
    expect(inserted?.referredByUserId).toBeNull();
  });
});

describe("application submission transition boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMemberAuth();
    mockAppFindFirst.mockReset().mockResolvedValue(null);
    mockProfileFindFirst.mockReset().mockResolvedValue({ status: "registered" });
    mockInsertReturning.mockReset().mockResolvedValue([{ id: "app-new" }]);
    mockFindEligibleReferrerByCode.mockReset().mockResolvedValue(null);
  });
  it.each(["active", "rejected", "approved"])(
    "rejects %s before saving profile or application data",
    async (status) => {
      mockProfileFindFirst.mockResolvedValue({ status });
      const result = await POST(makePostRequest(validApplication));
      expect(result.status).toBe(400);
      expect(mockProfileSet).not.toHaveBeenCalled();
      expect(mockInsertValues).not.toHaveBeenCalled();
    },
  );
  it("ignores caller-supplied status, role, userId and orgId", async () => {
    const result = await POST(
      makePostRequest({ ...validApplication, userId: "victim", orgId: "other", status: "active", role: "super_admin" }),
    );
    expect(result.status).toBe(200);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1", orgId: "org-1", status: "pending" }),
    );
    expect(mockProfileSet).toHaveBeenCalledWith({ status: "pending" });
    expect(mockTransaction).toHaveBeenCalledOnce();
    expect(mockProfileSet).not.toHaveBeenCalledWith(expect.objectContaining({ role: "super_admin" }));
  });
});

it("does not overwrite a draft when the member transition is invalid", async () => {
  vi.clearAllMocks();
  mockMemberAuth();
  mockAppFindFirst.mockResolvedValue({ id: "draft", status: "draft" });
  mockProfileFindFirst.mockResolvedValue({ status: "active" });
  const result = await POST(makePostRequest(validApplication));
  expect(result.status).toBe(400);
  expect(mockProfileSet).not.toHaveBeenCalled();
  expect(mockInsertValues).not.toHaveBeenCalled();
});

it("re-checks the referral on the submission transaction's connection, under the lock", async () => {
  vi.clearAllMocks();
  mockMemberAuth();
  mockAppFindFirst.mockResolvedValue(null);
  mockProfileFindFirst.mockResolvedValue({ status: "registered" });
  mockFindEligibleReferrerByCode.mockResolvedValue({ id: "ref" });
  await POST(makePostRequest(validApplication));
  // First the unlocked read that picks the profile to lock, then the re-check inside the transaction.
  expect(mockFindEligibleReferrerByCode).toHaveBeenCalledTimes(2);
  expect(mockFindEligibleReferrerByCode.mock.calls[0]?.[2]).toBeUndefined();
  expect(mockFindEligibleReferrerByCode.mock.calls[1]?.[2]).toBe(mockTransaction.mock.calls[0]?.[0]);
});

describe("referrer lock order (playa-0i3qp.11.2.39 PR3b-B review)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMemberAuth();
    locks.calls = [];
    locks.profiles = [];
    mockAppFindFirst.mockResolvedValue(null);
    mockProfileFindFirst.mockResolvedValue({ status: "registered" });
  });

  it("locks the caller and the referrer together, before the event", async () => {
    mockFindEligibleReferrerByCode.mockResolvedValue({ id: "ref" });
    expect((await POST(makePostRequest(validApplication))).status).toBe(200);
    expect(locks.calls).toEqual(["org", "profiles", "event"]);
    expect(locks.profiles).toEqual([["user-1", "ref"]]);
  });

  it("refuses with 409 when the code names a different referrer under the lock", async () => {
    mockFindEligibleReferrerByCode.mockResolvedValueOnce({ id: "ref" }).mockResolvedValueOnce({ id: "other" });
    const response = await POST(makePostRequest(validApplication));
    expect(response.status).toBe(409);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });
});

describe("draft submission serialization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMemberAuth();
    mockProfileFindFirst
      .mockReset()
      .mockResolvedValue({ status: "registered", firstName: "River", lastName: "Camper" });
    mockAppFindFirst.mockReset().mockResolvedValue(null);
    mockInsertReturning.mockReset().mockResolvedValue([{ id: "draft-new" }]);
  });
  it("locks before checking submitted state and refuses every draft write after submission", async () => {
    mockAppFindFirst.mockResolvedValue({ id: "submitted", status: "pending" });
    const response = await PATCH(makePostRequest({ draftStep: 2, firstName: "Changed" }));
    expect(response.status).toBe(400);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockProfileFindFirst.mock.invocationCallOrder[0]).toBeLessThan(mockAppFindFirst.mock.invocationCallOrder[0]);
    expect(mockProfileSet).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
  it("writes partial profile and draft data together under the submission lock", async () => {
    const response = await PATCH(makePostRequest({ draftStep: 2, firstName: "River", lastName: "Updated" }));
    expect(response.status).toBe(200);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockProfileFindFirst.mock.invocationCallOrder[0]).toBeLessThan(mockAppFindFirst.mock.invocationCallOrder[0]);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", userId: "user-1", status: "draft" }),
    );
  });
});

describe("application event scope (ADR-132)", () => {
  const EVENT_ID = "11111111-1111-4111-8111-111111111111";
  const event = { id: EVENT_ID, name: "Main", slug: "main", status: "published", startDate: null, endDate: null };

  beforeEach(() => {
    vi.clearAllMocks();
    mockMemberAuth();
    mockProfileFindFirst.mockResolvedValue({ status: "registered", firstName: "River", lastName: "Camper" });
    mockAppFindFirst.mockResolvedValue(undefined);
    mockInsertReturning.mockResolvedValue([{ id: "app-new" }]);
    mockResolveApplicationScope.mockReset().mockResolvedValue(ANNUAL_SCOPE);
  });

  it("submits into the active year's single event", async () => {
    mockResolveApplicationScope.mockResolvedValue({
      status: "resolved",
      year: ACTIVE_YEAR,
      eventId: EVENT_ID,
      eventStatus: "published",
    });
    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(200);
    expect(mockResolveApplicationScope).toHaveBeenCalledWith("org-1", { year: ACTIVE_YEAR, eventId: undefined });
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ year: ACTIVE_YEAR, eventId: EVENT_ID }));
  });

  it("stamps the scoped event and year, not the clock year (playa-0i3qp.11.2.24)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2034-03-01T12:00:00Z"));
    try {
      mockResolveApplicationScope.mockResolvedValue({
        status: "resolved",
        year: ACTIVE_YEAR,
        eventId: EVENT_ID,
        eventStatus: "published",
      });
      const res = await POST(makePostRequest({ ...validApplication, eventId: EVENT_ID }));
      expect(res.status).toBe(200);
      expect(mockResolveApplicationScope).toHaveBeenCalledWith("org-1", { year: ACTIVE_YEAR, eventId: EVENT_ID });
      expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ year: ACTIVE_YEAR, eventId: EVENT_ID }));
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it("keeps event_id null on the annual path", async () => {
    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(200);
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ year: ACTIVE_YEAR, eventId: null }));
  });

  it("saves a draft into the resolved event", async () => {
    mockResolveApplicationScope.mockResolvedValue({
      status: "resolved",
      year: ACTIVE_YEAR,
      eventId: EVENT_ID,
      eventStatus: "published",
    });
    const req = new Request("http://localhost/api/member/application", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ draftStep: 2, eventId: EVENT_ID }),
    }) as unknown as NextRequest;
    const res = await PATCH(req);
    expect(res.status).toBe(200);
    expect(mockResolveApplicationScope).toHaveBeenCalledWith("org-1", { year: ACTIVE_YEAR, eventId: EVENT_ID });
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ year: ACTIVE_YEAR, eventId: EVENT_ID }));
  });

  it("409 EVENT_REQUIRED for an ambiguous year, before any write", async () => {
    mockResolveApplicationScope.mockResolvedValue({ status: "event_required", year: ACTIVE_YEAR, candidates: [event] });
    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { candidates: [{ id: EVENT_ID }] } });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  const scopeFor = (eventStatus: string) => ({ status: "resolved", year: ACTIVE_YEAR, eventId: EVENT_ID, eventStatus });
  const patchRequest = () =>
    new Request("http://localhost/api/member/application", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
      body: JSON.stringify({ draftStep: 2, eventId: EVENT_ID }),
    }) as unknown as NextRequest;

  it("404 for a member on a draft event, on reads and writes (ADR-128)", async () => {
    mockResolveApplicationScope.mockResolvedValue(scopeFor("draft"));
    expect((await GET(makeGetRequest())).status).toBe(404);
    expect((await POST(makePostRequest({ ...validApplication, eventId: EVENT_ID }))).status).toBe(404);
    expect((await PATCH(patchRequest())).status).toBe(404);
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("lets a member read an archived event's application but 403s writes (ADR-128)", async () => {
    mockResolveApplicationScope.mockResolvedValue(scopeFor("archived"));
    expect((await GET(makeGetRequest())).status).toBe(200);
    expect((await POST(makePostRequest({ ...validApplication, eventId: EVENT_ID }))).status).toBe(403);
    expect((await PATCH(patchRequest())).status).toBe(403);
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("lists only published candidates to a member and never picks the sole one", async () => {
    const draft = { ...event, id: "22222222-2222-4222-8222-222222222222", status: "draft" };
    mockResolveApplicationScope.mockResolvedValue({
      status: "event_required",
      year: ACTIVE_YEAR,
      candidates: [event, draft],
    });
    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(409);
    expect((await res.json()).details.candidates).toEqual([expect.objectContaining({ id: EVENT_ID })]);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("404 for a member when an ambiguous year has no published candidate", async () => {
    const draft = { ...event, status: "draft" };
    const archived = { ...event, id: "22222222-2222-4222-8222-222222222222", status: "archived" };
    mockResolveApplicationScope.mockResolvedValue({
      status: "event_required",
      year: ACTIVE_YEAR,
      candidates: [draft, archived],
    });
    expect((await POST(makePostRequest(validApplication))).status).toBe(404);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("keeps the unrestricted scope for an admin's read", async () => {
    mockMemberAuth("user-1", "admin");
    mockResolveApplicationScope.mockResolvedValue(scopeFor("draft"));
    expect((await GET(makeGetRequest())).status).toBe(200);
  });

  it("gives an admin's own write the applicant view (playa-0i3qp.11.2.39)", async () => {
    mockMemberAuth("user-1", "admin");
    const draft = { ...event, id: "22222222-2222-4222-8222-222222222222", status: "draft" };
    mockResolveApplicationScope.mockResolvedValue({
      status: "event_required",
      year: ACTIVE_YEAR,
      candidates: [event, draft],
    });
    const res = await POST(makePostRequest(validApplication));
    expect(res.status).toBe(409);
    expect((await res.json()).details.candidates).toEqual([expect.objectContaining({ id: EVENT_ID })]);

    mockResolveApplicationScope.mockResolvedValue(scopeFor("archived"));
    const archived = await PATCH(patchRequest());
    expect(archived.status).toBe(403);
    expect(await archived.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("checks the event inside the transaction, after the org and profile locks", async () => {
    locks.calls = [];
    mockResolveApplicationScope.mockResolvedValue(scopeFor("published"));
    expect((await POST(makePostRequest({ ...validApplication, eventId: EVENT_ID }))).status).toBe(200);
    expect(locks.calls).toEqual(["org", "profiles", "event"]);
    expect(locks.eventWritable).toHaveBeenCalledWith(expect.anything(), "org-1", EVENT_ID);
  });

  it.each([
    ["POST", () => POST(makePostRequest({ ...validApplication, eventId: EVENT_ID }))],
    ["PATCH", () => PATCH(patchRequest())],
  ])(
    "%s refuses an event archived after the scope check with 403 EVENT_READ_ONLY, writing nothing",
    async (_m, run) => {
      const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
      mockResolveApplicationScope.mockResolvedValue(scopeFor("published"));
      locks.eventWritable.mockRejectedValueOnce(new EventReadOnlyError(EVENT_ID));
      const res = await run();
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "This event is archived and read-only", code: "EVENT_READ_ONLY" });
      expect(mockInsertValues).not.toHaveBeenCalled();
      expect(mockProfileSet).not.toHaveBeenCalled();
    },
  );

  it("404 for a foreign eventId and 503 with no active camp year", async () => {
    mockResolveApplicationScope.mockResolvedValueOnce({ status: "event_not_found", eventId: EVENT_ID });
    expect((await POST(makePostRequest({ ...validApplication, eventId: EVENT_ID }))).status).toBe(404);
    mockConfiguredCampYear.mockResolvedValueOnce(null);
    expect((await GET(makeGetRequest())).status).toBe(503);
    expect(mockResolveApplicationScope).toHaveBeenCalledTimes(1);
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});
