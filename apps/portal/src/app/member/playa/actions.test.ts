import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({ orgId: "org-1" }),
}));

const { mockFindMany } = vi.hoisted(() => {
  const mockFindMany = vi.fn().mockResolvedValue([]);
  return { mockFindMany };
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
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

vi.mock("@playa-os/shared/playa", () => ({
  fetchPlayaEvents: vi.fn().mockResolvedValue([]),
  fetchPlayaArt: vi.fn().mockResolvedValue([]),
}));

import { logError } from "@playa-os/portal-infra/errors/logger";
import { fetchPlayaArt, fetchPlayaEvents, type PlayaEvent } from "@playa-os/shared/playa";

import { filterPlayaEventsByType, getPlayaArt, getPlayaEvents, getPlayaResources, searchPlayaEvents } from "./actions";

function event(partial: Partial<PlayaEvent> & { uid: string; title: string }): PlayaEvent {
  return { year: 2026, occurrence_set: [], ...partial } as PlayaEvent;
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
// getPlayaEvents / getPlayaArt — delegate to the shared BM module
// ---------------------------------------------------------------------------
describe("getPlayaEvents / getPlayaArt", () => {
  beforeEach(() => vi.clearAllMocks());

  it("delegates events to @playa-os/shared/playa", async () => {
    vi.mocked(fetchPlayaEvents).mockResolvedValue([event({ uid: "e1", title: "Sunrise Yoga" })]);
    const result = await getPlayaEvents();
    expect(fetchPlayaEvents).toHaveBeenCalledOnce();
    expect(result[0].uid).toBe("e1");
  });

  it("delegates art to @playa-os/shared/playa", async () => {
    vi.mocked(fetchPlayaArt).mockResolvedValue([{ uid: "a1", name: "The Temple", year: 2026 } as never]);
    const result = await getPlayaArt();
    expect(fetchPlayaArt).toHaveBeenCalledOnce();
    expect(result[0].uid).toBe("a1");
  });
});

// ---------------------------------------------------------------------------
// searchPlayaEvents
// ---------------------------------------------------------------------------
describe("searchPlayaEvents", () => {
  const mockEvents: PlayaEvent[] = [
    event({ uid: "e1", title: "Sunrise Yoga", description: "Morning yoga session", hosted_by_camp: "Camp Zen" }),
    event({ uid: "e2", title: "Bass Drop", description: "DJ set at the deep playa", hosted_by_camp: "Sound Camp" }),
    event({ uid: "e3", title: "Fire Spinning", description: null, hosted_by_camp: null }),
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchPlayaEvents).mockResolvedValue(mockEvents);
  });

  it("matches events by title (case-insensitive)", async () => {
    const result = await searchPlayaEvents("sunrise");
    expect(result.map((e) => e.uid)).toEqual(["e1"]);
  });

  it("matches events by description (case-insensitive)", async () => {
    const result = await searchPlayaEvents("deep playa");
    expect(result.map((e) => e.uid)).toEqual(["e2"]);
  });

  it("matches events by hosted_by_camp (case-insensitive)", async () => {
    const result = await searchPlayaEvents("camp zen");
    expect(result.map((e) => e.uid)).toEqual(["e1"]);
  });

  it("handles null description and hosted_by_camp gracefully", async () => {
    const result = await searchPlayaEvents("fire");
    expect(result.map((e) => e.uid)).toEqual(["e3"]);
  });

  it("returns empty array when no events match", async () => {
    const result = await searchPlayaEvents("nonexistent");
    expect(result).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// filterPlayaEventsByType — event_type is { label, abbr }
// ---------------------------------------------------------------------------
describe("filterPlayaEventsByType", () => {
  const mockEvents: PlayaEvent[] = [
    event({ uid: "e1", title: "Yoga", event_type: { label: "Class/Workshop", abbr: "work" } }),
    event({ uid: "e2", title: "DJ Set", event_type: { label: "Music", abbr: "musi" } }),
    event({ uid: "e3", title: "Pottery", event_type: { label: "Class/Workshop", abbr: "work" } }),
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchPlayaEvents).mockResolvedValue(mockEvents);
  });

  it("filters events by event_type.label", async () => {
    const result = await filterPlayaEventsByType("Class/Workshop");
    expect(result.map((e) => e.uid)).toEqual(["e1", "e3"]);
  });

  it("returns empty array when no events match the type", async () => {
    const result = await filterPlayaEventsByType("Ceremony");
    expect(result).toEqual([]);
  });
});
