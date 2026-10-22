import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({ orgId: "org-1" }),
}));

const { mockFindMany } = vi.hoisted(() => ({ mockFindMany: vi.fn().mockResolvedValue([]) }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      playaResources: {
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
    },
  },
}));

// Partial mock: `@playa-os/db/schema` now resolves to source (PLA-1047), so `relations.ts` imports
// real table objects from it. A bare factory replaced the whole module and left those undefined.
vi.mock("@playa-os/db/schema", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/db/schema")>()),
  playaResources: {
    orgId: "orgId",
    firstTimerOnly: "firstTimerOnly",
    sortOrder: "sortOrder",
  },
}));

import { logError } from "@playa-os/portal-infra/errors/logger";

import { getPlayaResources } from "./actions";

// ---------------------------------------------------------------------------
// getPlayaResources
// ---------------------------------------------------------------------------
describe("getPlayaResources", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindMany.mockResolvedValue([]);
  });

  it("returns mapped resources for a first-timer (all resources)", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "r1",
        title: "Sunscreen Guide",
        summary: "Protect yourself",
        externalUrl: "https://example.com/sun",
        icon: "sun",
        category: "safety",
        firstTimerOnly: true,
      },
      {
        id: "r2",
        title: "Water Station Map",
        summary: null,
        externalUrl: null,
        icon: null,
        category: "logistics",
        firstTimerOnly: false,
      },
    ]);

    const result = await getPlayaResources(true);

    expect(mockFindMany).toHaveBeenCalledOnce();
    expect(result).toEqual([
      {
        id: "r1",
        title: "Sunscreen Guide",
        summary: "Protect yourself",
        external_url: "https://example.com/sun",
        icon: "sun",
        category: "safety",
        first_timer_only: true,
      },
      {
        id: "r2",
        title: "Water Station Map",
        summary: null,
        external_url: null,
        icon: null,
        category: "logistics",
        first_timer_only: false,
      },
    ]);
  });

  it("returns mapped resources for a non-first-timer (first-timer-only filtered out)", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "r2",
        title: "Water Station Map",
        summary: null,
        externalUrl: null,
        icon: null,
        category: "logistics",
        firstTimerOnly: false,
      },
    ]);

    const result = await getPlayaResources(false);

    expect(mockFindMany).toHaveBeenCalledOnce();
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("r2");
  });

  it("maps undefined fields to null/false defaults", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "r3",
        title: "Minimal Resource",
        summary: undefined,
        externalUrl: undefined,
        icon: undefined,
        category: "general",
        firstTimerOnly: undefined,
      },
    ]);

    const result = await getPlayaResources(true);

    expect(result).toEqual([
      {
        id: "r3",
        title: "Minimal Resource",
        summary: null,
        external_url: null,
        icon: null,
        category: "general",
        first_timer_only: false,
      },
    ]);
  });

  it("returns an empty array and logs error when the DB query throws", async () => {
    const dbError = new Error("connection refused");
    mockFindMany.mockRejectedValue(dbError);

    const result = await getPlayaResources(true);

    expect(result).toEqual([]);
    expect(logError).toHaveBeenCalledWith(dbError, { action: "getPlayaResources" });
  });

  it("returns an empty array when no resources exist", async () => {
    mockFindMany.mockResolvedValue([]);

    const result = await getPlayaResources(false);

    expect(result).toEqual([]);
  });
});
