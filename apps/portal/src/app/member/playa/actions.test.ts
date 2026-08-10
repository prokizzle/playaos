import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({ orgId: "org-1" }),
}));

const { mockFindMany, mockExecute } = vi.hoisted(() => {
  const mockFindMany = vi.fn().mockResolvedValue([]);
  // listBmEvents/listBmArt go through dbAdmin.execute. drizzle-orm/postgres-js
  // returns rows as a plain array, not { rows: [...] }.
  const mockExecute = vi.fn().mockResolvedValue([]);
  return { mockFindMany, mockExecute };
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      playaResources: {
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
    },
    execute: (...args: unknown[]) => mockExecute(...args),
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

import { filterPlayaEventsByType, getPlayaArt, getPlayaEvents, getPlayaResources, searchPlayaEvents } from "./actions";

/** A row as `dbAdmin.execute` returns it for the events query (snake_case, plus the window count). */
function eventRow(partial: { uid: string; title: string } & Record<string, unknown>) {
  return {
    year: 2026,
    description: null,
    event_type: null,
    occurrence_set: [],
    all_day: false,
    other_location: null,
    url: null,
    hosted_by_camp_name: null,
    located_at_art_name: null,
    total: 1,
    ...partial,
  };
}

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
// getPlayaEvents / getPlayaArt — now read Postgres, not the Burning Man API
// ---------------------------------------------------------------------------
describe("getPlayaEvents / getPlayaArt", () => {
  beforeEach(() => vi.clearAllMocks());

  it("maps the joined camp and art names onto the event", async () => {
    mockExecute.mockResolvedValueOnce([
      eventRow({ uid: "e1", title: "Sunrise Yoga", hosted_by_camp_name: "Camp Zen", located_at_art_name: "The Man" }),
    ]);
    const result = await getPlayaEvents();
    expect(result[0].uid).toBe("e1");
    // The pre-PLA-992 shape exposed the raw hosted_by_camp uid here.
    expect(result[0].hostedByCampName).toBe("Camp Zen");
    expect(result[0].locatedAtArtName).toBe("The Man");
  });

  it("reads art from Postgres", async () => {
    mockExecute.mockResolvedValueOnce([
      {
        uid: "a1",
        year: 2026,
        name: "The Temple",
        artist: null,
        hometown: null,
        description: null,
        location_string: null,
        images: null,
        url: null,
        total: 1,
      },
    ]);
    const result = await getPlayaArt();
    expect(result[0].uid).toBe("a1");
    // A null jsonb images column must not surface as undefined — art-grid indexes it.
    expect(result[0].images).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// searchPlayaEvents — filtering moved into Postgres full-text search
// ---------------------------------------------------------------------------
describe("searchPlayaEvents", () => {
  beforeEach(() => vi.clearAllMocks());

  it("pushes the search term into SQL rather than filtering in memory", async () => {
    mockExecute.mockResolvedValueOnce([eventRow({ uid: "e1", title: "Sunrise Yoga" })]);
    const result = await searchPlayaEvents("sunrise");

    expect(result.map((e) => e.uid)).toEqual(["e1"]);
    // The term has to reach the query for FTS to happen at all; asserting only on
    // the returned rows would pass even if the argument were dropped entirely.
    const params = JSON.stringify(mockExecute.mock.calls[0]?.[0] ?? {});
    expect(params).toContain("sunrise");
  });

  it("returns an empty list when nothing matches", async () => {
    // No rows, then the two availability lookups (latest sync run, fallback year).
    mockExecute.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    expect(await searchPlayaEvents("nonexistent")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// filterPlayaEventsByType — eventType is { label, abbr }
// ---------------------------------------------------------------------------
describe("filterPlayaEventsByType", () => {
  beforeEach(() => vi.clearAllMocks());

  it("filters events by eventType.label", async () => {
    mockExecute.mockResolvedValueOnce([
      eventRow({ uid: "e1", title: "Yoga", event_type: { label: "Class/Workshop", abbr: "work" }, total: 3 }),
      eventRow({ uid: "e2", title: "DJ Set", event_type: { label: "Music", abbr: "musi" }, total: 3 }),
      eventRow({ uid: "e3", title: "Pottery", event_type: { label: "Class/Workshop", abbr: "work" }, total: 3 }),
    ]);
    const result = await filterPlayaEventsByType("Class/Workshop");
    expect(result.map((e) => e.uid)).toEqual(["e1", "e3"]);
  });

  it("returns empty array when no events match the type", async () => {
    mockExecute.mockResolvedValueOnce([
      eventRow({ uid: "e1", title: "Yoga", event_type: { label: "Class/Workshop", abbr: "work" } }),
    ]);
    expect(await filterPlayaEventsByType("Ceremony")).toEqual([]);
  });
});
