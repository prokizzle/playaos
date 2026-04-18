import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSelectWhere = vi.hoisted(() => vi.fn());
const mockUpdateWhere = vi.hoisted(() => vi.fn());
const mockListIntents = vi.hoisted(() => vi.fn());

vi.mock("@/lib/drizzle", () => ({
  db: {
    select: () => ({ from: () => ({ where: mockSelectWhere }) }),
    update: () => ({ set: () => ({ where: mockUpdateWhere }) }),
  },
}));

vi.mock("@/lib/crowded/client", () => ({
  getCrowdedClient: () => ({ listIntents: mockListIntents }),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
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
});
