import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
  }),
}));

const { mockFindMany } = vi.hoisted(() => {
  const mockFindMany = vi.fn().mockResolvedValue([]);
  return { mockFindMany };
});

vi.mock("@playa-os/db/client", () => ({
  db: {
    query: {
      playaResources: {
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
    },
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  playaResources: {
    orgId: "orgId",
    firstTimerOnly: "firstTimerOnly",
    sortOrder: "sortOrder",
  },
}));

import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";

import { filterPlayaEventsByType, getPlayaArt, getPlayaEvents, getPlayaResources, searchPlayaEvents } from "./actions";

declare const global: typeof globalThis & {
  fetch: ReturnType<typeof vi.fn>;
};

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

// ---------------------------------------------------------------------------
// fetchFromBurningManAPI (tested indirectly via getPlayaEvents / getPlayaArt)
// ---------------------------------------------------------------------------
describe("fetchFromBurningManAPI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn();
    process.env.BURNING_MAN_API_KEY = "test-key";
  });

  it("warns and returns empty when BURNING_MAN_API_KEY is not set", async () => {
    delete process.env.BURNING_MAN_API_KEY;

    const events = await getPlayaEvents();

    expect(events).toEqual([]);
    expect(logWarning).toHaveBeenCalledWith("BURNING_MAN_API_KEY not configured", {
      action: "fetchFromBurningManAPI",
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("returns parsed JSON on successful response", async () => {
    const mockEvents = [{ id: "e1", title: "Sunrise Ceremony" }];
    global.fetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(mockEvents),
    });

    const events = await getPlayaEvents();

    expect(events).toEqual(mockEvents);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/events?year="),
      expect.objectContaining({
        headers: {
          Authorization: "apikey test-key",
          Accept: "application/json",
        },
      }),
    );
  });

  it("logs a warning (not an error) when the API returns 401", async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
    });

    const events = await getPlayaEvents();

    expect(events).toEqual([]);
    expect(logWarning).toHaveBeenCalledWith(
      "Burning Man API error: 401 Unauthorized",
      expect.objectContaining({
        action: "fetchFromBurningManAPI",
        extra: { status: 401, statusText: "Unauthorized" },
      }),
    );
    expect(logError).not.toHaveBeenCalled();
  });

  it("logs a warning (not an error) when the API returns 403", async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      status: 403,
      statusText: "Forbidden",
    });

    const events = await getPlayaEvents();

    expect(events).toEqual([]);
    expect(logWarning).toHaveBeenCalledWith(
      "Burning Man API error: 403 Forbidden",
      expect.objectContaining({
        action: "fetchFromBurningManAPI",
        extra: { status: 403, statusText: "Forbidden" },
      }),
    );
    expect(logError).not.toHaveBeenCalled();
  });

  it("logs an error when the API returns a 500-level response", async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
    });

    const events = await getPlayaEvents();

    expect(events).toEqual([]);
    expect(logError).toHaveBeenCalledWith(
      "Burning Man API error: 500 Internal Server Error",
      expect.objectContaining({
        action: "fetchFromBurningManAPI",
        extra: { status: 500, statusText: "Internal Server Error" },
      }),
    );
    expect(logWarning).not.toHaveBeenCalled();
  });

  it("logs an error and returns empty when fetch throws a network error", async () => {
    const networkError = new Error("fetch failed");
    global.fetch.mockRejectedValue(networkError);

    const events = await getPlayaEvents();

    expect(events).toEqual([]);
    expect(logError).toHaveBeenCalledWith(networkError, { action: "fetchFromBurningManAPI" });
  });

  it("logs an error for non-auth HTTP errors (e.g. 404)", async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      status: 404,
      statusText: "Not Found",
    });

    const events = await getPlayaEvents();

    expect(events).toEqual([]);
    expect(logError).toHaveBeenCalledWith(
      "Burning Man API error: 404 Not Found",
      expect.objectContaining({
        action: "fetchFromBurningManAPI",
        extra: { status: 404, statusText: "Not Found" },
      }),
    );
    expect(logWarning).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// getPlayaArt
// ---------------------------------------------------------------------------
describe("getPlayaArt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn();
    process.env.BURNING_MAN_API_KEY = "test-key";
  });

  it("returns art installations on success", async () => {
    const mockArt = [{ id: "a1", name: "The Temple", artist: "Artist X" }];
    global.fetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(mockArt),
    });

    const art = await getPlayaArt();

    expect(art).toEqual(mockArt);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/art?year="),
      expect.objectContaining({
        headers: { Authorization: "apikey test-key", Accept: "application/json" },
      }),
    );
  });

  it("returns empty array when API returns null", async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(null),
    });

    const art = await getPlayaArt();

    expect(art).toEqual([]);
  });

  it("returns empty array when API key is missing", async () => {
    delete process.env.BURNING_MAN_API_KEY;

    const art = await getPlayaArt();

    expect(art).toEqual([]);
    expect(logWarning).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// getPlayaEvents (additional cases beyond fetchFromBurningManAPI coverage)
// ---------------------------------------------------------------------------
describe("getPlayaEvents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn();
    process.env.BURNING_MAN_API_KEY = "test-key";
  });

  it("returns empty array when API returns null data", async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(null),
    });

    const events = await getPlayaEvents();

    expect(events).toEqual([]);
  });

  it("passes the current year in the query parameter", async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue([]),
    });

    await getPlayaEvents();

    const year = new Date().getFullYear();
    expect(global.fetch).toHaveBeenCalledWith(
      `https://api.burningman.org/api/v1/events?year=${year}`,
      expect.anything(),
    );
  });
});

// ---------------------------------------------------------------------------
// searchPlayaEvents
// ---------------------------------------------------------------------------
describe("searchPlayaEvents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn();
    process.env.BURNING_MAN_API_KEY = "test-key";
  });

  const mockEvents = [
    {
      id: "e1",
      title: "Sunrise Yoga",
      description: "Morning yoga session",
      event_type: "workshop",
      hosted_by_camp: "Camp Zen",
    },
    {
      id: "e2",
      title: "Bass Drop",
      description: "DJ set at the deep playa",
      event_type: "music",
      hosted_by_camp: "Sound Camp",
    },
    {
      id: "e3",
      title: "Fire Spinning",
      description: null,
      event_type: "performance",
      hosted_by_camp: null,
    },
  ];

  function setupMockEvents() {
    global.fetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(mockEvents),
    });
  }

  it("matches events by title (case-insensitive)", async () => {
    setupMockEvents();

    const result = await searchPlayaEvents("sunrise");

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("e1");
  });

  it("matches events by description (case-insensitive)", async () => {
    setupMockEvents();

    const result = await searchPlayaEvents("deep playa");

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("e2");
  });

  it("matches events by hosted_by_camp (case-insensitive)", async () => {
    setupMockEvents();

    const result = await searchPlayaEvents("camp zen");

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("e1");
  });

  it("returns empty array when no events match", async () => {
    setupMockEvents();

    const result = await searchPlayaEvents("nonexistent");

    expect(result).toEqual([]);
  });

  it("handles null description and hosted_by_camp gracefully", async () => {
    setupMockEvents();

    // "fire" matches title of e3 which has null description and hosted_by_camp
    const result = await searchPlayaEvents("fire");

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("e3");
  });

  it("returns multiple matches when query is broad", async () => {
    setupMockEvents();

    // "camp" appears in hosted_by_camp of e1 and e2
    const result = await searchPlayaEvents("camp");

    expect(result).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// filterPlayaEventsByType
// ---------------------------------------------------------------------------
describe("filterPlayaEventsByType", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn();
    process.env.BURNING_MAN_API_KEY = "test-key";
  });

  const mockEvents = [
    { id: "e1", title: "Yoga", event_type: "workshop" },
    { id: "e2", title: "DJ Set", event_type: "music" },
    { id: "e3", title: "Pottery", event_type: "workshop" },
  ];

  function setupMockEvents() {
    global.fetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(mockEvents),
    });
  }

  it("filters events by exact event_type match", async () => {
    setupMockEvents();

    const result = await filterPlayaEventsByType("workshop");

    expect(result).toHaveLength(2);
    expect(result.map((e) => e.id)).toEqual(["e1", "e3"]);
  });

  it("returns only matching type", async () => {
    setupMockEvents();

    const result = await filterPlayaEventsByType("music");

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("e2");
  });

  it("returns empty array when no events match the type", async () => {
    setupMockEvents();

    const result = await filterPlayaEventsByType("ceremony");

    expect(result).toEqual([]);
  });

  it("returns empty array when there are no events at all", async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue([]),
    });

    const result = await filterPlayaEventsByType("workshop");

    expect(result).toEqual([]);
  });
});
