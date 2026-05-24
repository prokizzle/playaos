import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireAdminContext = vi.hoisted(() => vi.fn());
const mockUpdateReturning = vi.hoisted(() => vi.fn());
const mockInvalidate = vi.hoisted(() => ({ marketingPagesEdit: vi.fn() }));

vi.mock("@/lib/auth/clerk", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => ({
          returning: mockUpdateReturning,
        })),
      })),
    })),
  },
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: mockInvalidate,
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

import { publishPage, saveBlocks } from "./actions";

const adminCtx = { profileId: "profile-1", userId: "user-1", role: "admin" as const };

const validBlocks = [{ id: "b1", kind: "hero", props: { title: "Hello" } }];

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAdminContext.mockResolvedValue(adminCtx);
  mockUpdateReturning.mockResolvedValue([{ updatedAt: "2026-05-06T20:00:00Z" }]);
});

describe("saveBlocks", () => {
  it("succeeds for an admin user with valid blocks", async () => {
    const result = await saveBlocks("pricing", validBlocks);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.updatedAt).toBe("2026-05-06T20:00:00Z");
    }
    expect(mockInvalidate.marketingPagesEdit).toHaveBeenCalledWith("pricing");
  });

  it("returns 403 when caller is not an admin", async () => {
    const { ForbiddenError } = await import("@playa-os/portal-infra/errors/errors");
    mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await saveBlocks("pricing", validBlocks);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("FORBIDDEN");
    }
  });

  it("returns NOT_FOUND when the page row doesn't exist", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);
    const result = await saveBlocks("nonexistent", validBlocks);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("NOT_FOUND");
      expect(result.error).toMatch(/Page not found/);
    }
  });

  it("returns VALIDATION on a malformed block (missing kind)", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: testing runtime validation rejection
    const bad = [{ id: "b1", props: {} }] as any;
    const result = await saveBlocks("pricing", bad);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("VALIDATION");
    }
  });
});

describe("publishPage", () => {
  const FETCH_OK = {
    ok: true,
    json: async () => ({ job: { id: "dpl_abc123", state: "INITIALIZING", createdAt: 0 } }),
  } as unknown as Response;

  beforeEach(() => {
    vi.stubEnv("VERCEL_MARKETING_DEPLOY_HOOK", "https://api.vercel.com/v1/integrations/deploy/test");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(FETCH_OK);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("succeeds for an admin and returns the deployment id", async () => {
    const result = await publishPage("pricing");
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.deploymentId).toBe("dpl_abc123");
    }
  });

  it("returns 403 when caller is not an admin", async () => {
    const { ForbiddenError } = await import("@playa-os/portal-infra/errors/errors");
    mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await publishPage("pricing");
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("FORBIDDEN");
    }
  });

  it("returns UNKNOWN when VERCEL_MARKETING_DEPLOY_HOOK isn't configured", async () => {
    vi.stubEnv("VERCEL_MARKETING_DEPLOY_HOOK", "");
    const result = await publishPage("pricing");
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("UNKNOWN");
      expect(result.error).toMatch(/not configured/);
    }
  });

  it("returns UNKNOWN when the deploy hook returns non-2xx", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({ ok: false, status: 503 } as Response);
    const result = await publishPage("pricing");
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("UNKNOWN");
      expect(result.error).toMatch(/HTTP 503/);
    }
  });

  it("returns UNKNOWN when the response body has no job id", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    } as unknown as Response);
    const result = await publishPage("pricing");
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toMatch(/no job id/);
    }
  });
});
