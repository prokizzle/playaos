import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

const mockFrom = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() => Promise.resolve({ from: mockFrom })),
}));

import { logError, logWarning } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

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
  });

  function buildResourcesMock(data: unknown[], hasError = false) {
    const result = { data, error: hasError ? { message: "db error" } : null };
    // order() is called before the isFirstTimer branch, so its return value must be:
    //   - awaitable (for the first-timer path)
    //   - have .eq() (for the non-first-timer path), whose result is also awaitable
    const thenable = Object.assign(Promise.resolve(result), {
      eq: vi.fn().mockResolvedValue(result),
    });
    const order = vi.fn().mockReturnValue(thenable);
    const select = vi.fn().mockReturnValue({ order });
    mockFrom.mockReturnValue({ select });
  }

  it("returns all resources when isFirstTimer is true (no eq filter)", async () => {
    buildResourcesMock([
      {
        id: "r1",
        title: "First Timer Guide",
        summary: null,
        external_url: null,
        icon: null,
        category: "guide",
        first_timer_only: true,
      },
      {
        id: "r2",
        title: "General Info",
        summary: null,
        external_url: null,
        icon: null,
        category: "info",
        first_timer_only: false,
      },
    ]);

    const result = await getPlayaResources(true);

    expect(result).toHaveLength(2);
    expect(result[0].id).toBe("r1");
  });

  it("filters by first_timer_only=false when isFirstTimer is false", async () => {
    buildResourcesMock([
      {
        id: "r2",
        title: "General Info",
        summary: null,
        external_url: null,
        icon: null,
        category: "info",
        first_timer_only: false,
      },
    ]);

    const result = await getPlayaResources(false);

    expect(result).toHaveLength(1);
  });

  it("logs error and returns empty array when query fails", async () => {
    buildResourcesMock([], true);

    const result = await getPlayaResources(true);

    expect(result).toEqual([]);
    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      { message: "db error" },
      expect.objectContaining({ action: "getPlayaResources" }),
    );
  });

  it("falls back to [] when data is null (line 34 ?? right branch)", async () => {
    // error: null to isolate the data ?? [] fallback (not the error branch)
    const result_mock = { data: null, error: null };
    const thenable = Object.assign(Promise.resolve(result_mock), {
      eq: vi.fn().mockResolvedValue(result_mock),
    });
    const order = vi.fn().mockReturnValue(thenable);
    const select = vi.fn().mockReturnValue({ order });
    mockFrom.mockReturnValue({ select });

    const result = await getPlayaResources(true);

    expect(result).toEqual([]);
  });

  it("defaults first_timer_only to false when null (line 36 ?? right branch)", async () => {
    buildResourcesMock([
      {
        id: "r1",
        title: "Resource",
        summary: null,
        external_url: null,
        icon: null,
        category: "info",
        first_timer_only: null,
      },
    ]);

    const result = await getPlayaResources(true);

    expect(result[0].first_timer_only).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// getPlayaEvents / Burning Man API logging
// ---------------------------------------------------------------------------

describe("getPlayaEvents / Burning Man API logging", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn());
    process.env.BURNING_MAN_API_KEY = "test-key";
  });

  it("logs a warning (not an error) when the Burning Man API returns 401 Unauthorized", async () => {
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

  it("logs an error when the Burning Man API returns a 500-level response", async () => {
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

  it("logs a warning and returns null when BURNING_MAN_API_KEY is not set", async () => {
    delete process.env.BURNING_MAN_API_KEY;

    const events = await getPlayaEvents();

    expect(events).toEqual([]);
    expect(vi.mocked(logWarning)).toHaveBeenCalledWith(
      "BURNING_MAN_API_KEY not configured",
      expect.objectContaining({ action: "fetchFromBurningManAPI" }),
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("logs error and returns [] when fetch throws", async () => {
    const fetchError = new Error("Network error");
    global.fetch.mockRejectedValue(fetchError);

    const events = await getPlayaEvents();

    expect(events).toEqual([]);
    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      fetchError,
      expect.objectContaining({ action: "fetchFromBurningManAPI" }),
    );
  });

  it("returns parsed events on successful API response", async () => {
    const mockEvents = [{ id: "evt-1", title: "Sunrise Dance", year: 2026 }];
    global.fetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(mockEvents),
    });

    const events = await getPlayaEvents();

    expect(events).toEqual(mockEvents);
  });
});

// ---------------------------------------------------------------------------
// getPlayaArt
// ---------------------------------------------------------------------------

describe("getPlayaArt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn());
    process.env.BURNING_MAN_API_KEY = "test-key";
  });

  it("returns parsed art on successful API response", async () => {
    const mockArt = [{ id: "art-1", name: "Temple of Stars", year: 2026 }];
    global.fetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(mockArt),
    });

    const art = await getPlayaArt();

    expect(art).toEqual(mockArt);
  });

  it("returns [] when API call fails", async () => {
    global.fetch.mockResolvedValue({ ok: false, status: 500, statusText: "Error" });

    const art = await getPlayaArt();

    expect(art).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// searchPlayaEvents / filterPlayaEventsByType
// ---------------------------------------------------------------------------

const SAMPLE_EVENTS = [
  {
    id: "e1",
    title: "Sunrise Dance",
    description: "Dance at sunrise hosted by Camp Waffles",
    event_type: "performance",
    year: 2026,
    occurrence_set: [],
    hosted_by_camp: "Camp Waffles",
    located_at_art: null,
    url: null,
    contact: null,
  },
  {
    id: "e2",
    title: "Art Tour",
    description: null,
    event_type: "tour",
    year: 2026,
    occurrence_set: [],
    hosted_by_camp: null,
    located_at_art: null,
    url: null,
    contact: null,
  },
];

describe("searchPlayaEvents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(SAMPLE_EVENTS),
    });
    process.env.BURNING_MAN_API_KEY = "test-key";
  });

  it("returns events matching by title", async () => {
    const result = await searchPlayaEvents("sunrise");

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("e1");
  });

  it("returns events matching by description", async () => {
    const result = await searchPlayaEvents("dance at sunrise");

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("e1");
  });

  it("returns events matching by hosted_by_camp", async () => {
    const result = await searchPlayaEvents("Camp Waffles");

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("e1");
  });

  it("returns empty array when no events match", async () => {
    const result = await searchPlayaEvents("nonexistent");

    expect(result).toEqual([]);
  });
});

describe("filterPlayaEventsByType", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(SAMPLE_EVENTS),
    });
    process.env.BURNING_MAN_API_KEY = "test-key";
  });

  it("returns only events matching the specified type", async () => {
    const result = await filterPlayaEventsByType("performance");

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("e1");
  });

  it("returns empty array when no events match the type", async () => {
    const result = await filterPlayaEventsByType("workshop");

    expect(result).toEqual([]);
  });
});

describe("playa resources and search helpers", () => {
  let mockEq: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.BURNING_MAN_API_KEY = "test-key";
    mockEq = vi.fn(() =>
      Promise.resolve({
        data: [
          {
            id: "r2",
            title: "General Survival",
            summary: "Useful for everyone",
            external_url: null,
            icon: null,
            category: "guide",
            first_timer_only: false,
          },
        ],
        error: null,
      }),
    );
    const query = {
      select: vi.fn(() => query),
      order: vi.fn(() => query),
      eq: mockEq,
      // biome-ignore lint/suspicious/noThenProperty: Thenable mock pattern for awaitable Supabase query builder
      then: (resolve: (value: unknown) => void) =>
        resolve({
          data: [
            {
              id: "r1",
              title: "First Timer Guide",
              summary: "Helpful guide",
              external_url: null,
              icon: null,
              category: "guide",
              first_timer_only: true,
            },
            {
              id: "r2",
              title: "General Survival",
              summary: "Useful for everyone",
              external_url: null,
              icon: null,
              category: "guide",
              first_timer_only: false,
            },
          ],
          error: null,
        }),
    };

    vi.mocked(createClient).mockResolvedValue({
      from: vi.fn(() => query),
    } as never);
  });

  afterEach(() => {
    delete process.env.BURNING_MAN_API_KEY;
  });

  it("filters first-timer-only resources for returning campers", async () => {
    const results = await getPlayaResources(false);
    expect(mockEq).toHaveBeenCalledWith("first_timer_only", false);
    expect(results.every((r) => r.first_timer_only === false)).toBe(true);
  });

  it("searchPlayaEvents matches title, description, and host camp", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve([
          {
            id: "e1",
            title: "Sunrise Yoga",
            description: "Morning stretch",
            hosted_by_camp: "Camp Calm",
            event_type: "Wellness",
            year: 2026,
            occurrence_set: [],
            located_at_art: null,
            url: null,
            contact: null,
          },
        ]),
    });

    const byTitle = await searchPlayaEvents("yoga");
    const byDescription = await searchPlayaEvents("stretch");
    const byCamp = await searchPlayaEvents("calm");

    expect(byTitle).toHaveLength(1);
    expect(byDescription).toHaveLength(1);
    expect(byCamp).toHaveLength(1);
  });

  it("filterPlayaEventsByType returns only matching types", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve([
          {
            id: "e1",
            title: "Sunrise Yoga",
            description: null,
            hosted_by_camp: null,
            event_type: "Wellness",
            year: 2026,
            occurrence_set: [],
            located_at_art: null,
            url: null,
            contact: null,
          },
          {
            id: "e2",
            title: "Sound Bath",
            description: null,
            hosted_by_camp: null,
            event_type: "Music",
            year: 2026,
            occurrence_set: [],
            located_at_art: null,
            url: null,
            contact: null,
          },
        ]),
    });

    const results = await filterPlayaEventsByType("Wellness");
    expect(results).toHaveLength(1);
    expect(results[0]?.event_type).toBe("Wellness");
  });
});
