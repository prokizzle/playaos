import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => ({
  query: {
    campKeys: { findFirst: vi.fn() },
    organizations: { findFirst: vi.fn() },
    orgConfigs: { findFirst: vi.fn() },
  },
}));
vi.mock("@playa-os/db/client", () => ({ db: dbMock }));
vi.mock("@playa-os/db/schema", () => ({
  campKeys: {},
  orgConfigs: {},
  organizations: {},
}));

import { embedConfig } from "../config";

function req(path: string) {
  return embedConfig.request(path);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/embed/v1/config", () => {
  it("returns 400 when camp_key is missing", async () => {
    const res = await req("/");
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("invalid_key");
  });

  it("returns 400 when camp_key has invalid format", async () => {
    const res = await req("/?camp_key=not-a-valid-key");
    expect(res.status).toBe(400);
  });

  it("returns 404 for unknown camp key", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue(null);

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000000");
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("not_found");
  });

  it("returns org config for valid active key", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue({ orgId: "org-1" });
    dbMock.query.organizations.findFirst.mockResolvedValue({ name: "Test Camp", slug: "test-camp" });
    dbMock.query.orgConfigs.findFirst.mockResolvedValue({
      featureFlags: { dues: true, directory: false, apply: true },
    });

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000001");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.org).toEqual({ name: "Test Camp", slug: "test-camp" });
    expect(body.features).toEqual({ dues: true, directory: false, apply: true });
    expect(res.headers.get("Cache-Control")).toContain("max-age=60");
  });

  it("returns 404 when key is revoked", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue(null);

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000001");
    expect(res.status).toBe(404);
  });

  it("returns 404 when org no longer exists", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue({ orgId: "org-missing" });
    dbMock.query.organizations.findFirst.mockResolvedValue(null);
    dbMock.query.orgConfigs.findFirst.mockResolvedValue(null);

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000001");
    expect(res.status).toBe(404);
  });

  it("returns default features when org has no config", async () => {
    dbMock.query.campKeys.findFirst.mockResolvedValue({ orgId: "org-1" });
    dbMock.query.organizations.findFirst.mockResolvedValue({ name: "New Camp", slug: "new-camp" });
    dbMock.query.orgConfigs.findFirst.mockResolvedValue(null);

    const res = await req("/?camp_key=pk_live_00000000000000000000000000000001");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.features).toEqual({ dues: true, directory: true, apply: true });
  });
});
