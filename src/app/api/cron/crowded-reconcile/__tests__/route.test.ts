import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSelectWhere = vi.hoisted(() => vi.fn());
const mockUpdateWhere = vi.hoisted(() => vi.fn());
const mockListIntents = vi.hoisted(() => vi.fn());
const mockLogWarning = vi.hoisted(() => vi.fn());

vi.mock("@/lib/drizzle", () => ({
  db: {
    select: () => ({ from: () => ({ where: mockSelectWhere }) }),
    update: () => ({ set: () => ({ where: mockUpdateWhere }) }),
  },
}));

vi.mock("@playa-os/portal-data/crowded/client", () => ({
  getCrowdedClient: () => ({ listIntents: mockListIntents, getChapter: vi.fn() }),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: mockLogWarning,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockSelectWhere.mockReset();
  mockListIntents.mockReset();
  mockUpdateWhere.mockReset();
  vi.stubEnv("CRON_SECRET", "test-secret");
  mockUpdateWhere.mockResolvedValue(undefined);
});

function makeRequest(auth?: string) {
  return new NextRequest("http://localhost/api/cron/crowded-reconcile", {
    headers: { authorization: auth ?? "Bearer test-secret" },
  });
}

describe("GET /api/cron/crowded-reconcile", () => {
  it("returns 401 without valid CRON_SECRET", async () => {
    const { GET } = await import("../route");
    const req = makeRequest("Bearer wrong-secret");
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it("returns 200 with valid auth and no active orgs", async () => {
    mockSelectWhere.mockResolvedValue([]);
    const { GET } = await import("../route");
    const req = makeRequest();
    const res = await GET(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  it("returns 500 if CRON_SECRET not set", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const { GET } = await import("../route");
    const req = makeRequest();
    const res = await GET(req);
    expect(res.status).toBe(500);
  });

  it("patches local payment when Crowded intent status differs", async () => {
    const org = {
      id: "org-1",
      crowdedChapterId: "ch-1",
      crowdedStatus: "active",
      financialProvider: "crowded",
    };
    const coll = { id: "col-1", crowdedCollectionId: "cc-1", status: "active", orgId: "org-1" };
    mockSelectWhere
      .mockResolvedValueOnce([org])
      .mockResolvedValueOnce([coll])
      .mockResolvedValueOnce([{ id: "pay-1", crowdedIntentId: "intent-1", paymentStatus: "pending" }]);
    mockListIntents.mockResolvedValue({
      intents: [{ id: "intent-1", status: "paid" }],
      hasMore: false,
      cursor: undefined,
    });

    const { GET } = await import("../route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, discrepancies: 1, patched: 1 });
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("paginates listIntents when hasMore is true", async () => {
    const org = {
      id: "org-1",
      crowdedChapterId: "ch-1",
      crowdedStatus: "active",
      financialProvider: "crowded",
    };
    const coll = { id: "col-1", crowdedCollectionId: "cc-1", status: "active", orgId: "org-1" };
    mockSelectWhere
      .mockResolvedValueOnce([org])
      .mockResolvedValueOnce([coll])
      .mockResolvedValueOnce([{ id: "pay-1", crowdedIntentId: "intent-1", paymentStatus: "pending" }]);
    mockListIntents
      .mockResolvedValueOnce({
        intents: [{ id: "intent-1", status: "paid" }],
        hasMore: true,
        cursor: "next-cursor",
      })
      .mockResolvedValueOnce({ intents: [], hasMore: false, cursor: undefined });

    const { GET } = await import("../route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    expect(mockListIntents).toHaveBeenCalledTimes(2);
    expect(mockListIntents).toHaveBeenNthCalledWith(2, "ch-1", "cc-1", "next-cursor");
  });

  it("logs collection errors and still returns 200", async () => {
    const { logError } = await import("@playa-os/portal-infra/errors/logger");
    const org = {
      id: "org-1",
      crowdedChapterId: "ch-1",
      crowdedStatus: "active",
      financialProvider: "crowded",
    };
    const coll = { id: "col-1", crowdedCollectionId: "cc-1", status: "active", orgId: "org-1" };
    mockSelectWhere.mockResolvedValueOnce([org]).mockResolvedValueOnce([coll]);
    mockListIntents.mockRejectedValue(new Error("Crowded API unavailable"));

    const { GET } = await import("../route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    expect(logError).toHaveBeenCalled();
  });

  it("returns 500 when loading orgs throws", async () => {
    const { logError } = await import("@playa-os/portal-infra/errors/logger");
    mockSelectWhere.mockRejectedValue(new Error("database down"));

    const { GET } = await import("../route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    expect(logError).toHaveBeenCalled();
  });

  it("logs a warning when discrepancy count exceeds threshold", async () => {
    const org = {
      id: "org-1",
      crowdedChapterId: "ch-1",
      crowdedStatus: "active",
      financialProvider: "crowded",
    };
    const coll = { id: "col-1", crowdedCollectionId: "cc-1", status: "active", orgId: "org-1" };
    const intents = Array.from({ length: 6 }, (_, i) => ({
      id: `intent-${i}`,
      status: "paid" as const,
    }));
    const selectQueue: unknown[] = [[org], [coll]];
    for (let i = 0; i < 6; i++) {
      selectQueue.push([{ id: `pay-${i}`, crowdedIntentId: `intent-${i}`, paymentStatus: "pending" }]);
    }
    mockSelectWhere.mockImplementation(() => {
      const next = selectQueue.shift();
      if (next === undefined) {
        return Promise.resolve([]);
      }
      return Promise.resolve(next);
    });
    mockListIntents.mockResolvedValue({ intents, hasMore: false, cursor: undefined });

    const { GET } = await import("../route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.discrepancies).toBe(6);
    expect(mockLogWarning).toHaveBeenCalled();
  });
});
