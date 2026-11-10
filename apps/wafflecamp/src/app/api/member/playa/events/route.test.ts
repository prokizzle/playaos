import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure } from "@/test/api-auth";

// --- Mocks ---

vi.mock("@/lib/api/auth", () => ({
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

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}));

/**
 * Build a fully-chainable Supabase query mock.
 * Every property access returns a function that returns the same proxy.
 * `.range()` and `.then()` resolve with the configured result.
 */
type QueryResult = { data: unknown[] | null; count?: number | null; error?: unknown };
type ResultProvider = (table: string, callIndex: number) => QueryResult;

let resultProvider: ResultProvider;
let fromCallCount: number;
/** Arguments passed to `.or()`, so search-filter escaping is assertable. */
let orCalls: unknown[][];

function makeChainableQuery(table: string, callIndex: number): unknown {
  const resolve = () => {
    const r = resultProvider(table, callIndex);
    return { data: r.data, count: r.count ?? r.data?.length ?? 0, error: r.error ?? null };
  };

  // biome-ignore lint/suspicious/noExplicitAny: test mock proxy
  const thenableHandler: ProxyHandler<any> = {
    get: (_target, prop: string) => {
      if (prop === "then") {
        return (onFulfilled: (v: unknown) => void) => {
          onFulfilled(resolve());
        };
      }
      if (prop === "range") {
        return (..._args: unknown[]) => Promise.resolve(resolve());
      }
      return (...args: unknown[]) => {
        if (prop === "or") orCalls.push(args);
        return new Proxy({}, thenableHandler);
      };
    },
  };

  return new Proxy({}, thenableHandler);
}

const mockFrom = vi.fn();

vi.mock("@/lib/supabase/bm-client", () => ({
  createBmClient: vi.fn(() => ({
    from: mockFrom,
  })),
}));

vi.mock("@/lib/supabase/bm-helpers", async () => {
  const actual = await vi.importActual<typeof import("@/lib/supabase/bm-helpers")>("@/lib/supabase/bm-helpers");
  return {
    ...actual,
    getCurrentBmYear: vi.fn().mockResolvedValue(2026),
  };
});

let GET: (request: NextRequest) => Promise<Response>;

function makeRequest(params: Record<string, string> = {}): NextRequest {
  const url = new URL("http://localhost/api/member/playa/events");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return new Request(url.toString(), {
    method: "GET",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

const sampleEventRows = [
  {
    uid: "evt-uid-1",
    title: "DJ Night",
    description: "Electronic music all night",
    event_type: "music",
    event_type_abbr: "MUS",
    hosted_by_camp: "Bass Camp",
    located_at_art: null,
    url: null,
    all_day: false,
  },
  {
    uid: "evt-uid-2",
    title: "Sunrise Ceremony",
    description: "Morning ceremony at the temple",
    event_type: "ceremony",
    event_type_abbr: "CER",
    hosted_by_camp: "Temple Crew",
    located_at_art: null,
    url: "https://example.com/sunrise",
    all_day: false,
  },
  {
    uid: "evt-uid-3",
    title: "Yoga Flow",
    description: "Gentle morning yoga",
    event_type: "workshop",
    event_type_abbr: "WRK",
    hosted_by_camp: "Zen Camp",
    located_at_art: null,
    url: null,
    all_day: false,
  },
];

const sampleOccurrences = [
  {
    event_uid: "evt-uid-1",
    start_time: "2026-08-26T22:00:00Z",
    end_time: "2026-08-27T06:00:00Z",
    date: "2026-08-26",
  },
  {
    event_uid: "evt-uid-2",
    start_time: "2026-08-25T06:00:00Z",
    end_time: "2026-08-25T07:00:00Z",
    date: "2026-08-25",
  },
  {
    event_uid: "evt-uid-3",
    start_time: "2026-08-25T08:00:00Z",
    end_time: "2026-08-25T09:00:00Z",
    date: "2026-08-25",
  },
];

describe("GET /api/member/playa/events", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.resetModules();
    orCalls = [];
    fromCallCount = 0;

    const mod = await import("./route");
    GET = mod.GET;

    const authMod = await import("@/lib/api/auth");
    vi.mocked(authMod.getAuthenticatedUser).mockResolvedValue({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      user: { id: "user-1" } as any,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      supabase: {} as any,
      error: null,
    });
  });

  function setupDefaultMocks() {
    // Without date filter the route calls .from() in this order:
    //  0: bm_events  (main query -- uses .range())
    //  1: bm_occurrences (occurrences for returned events -- awaited directly)
    //  2: bm_events  (event types dropdown -- awaited directly)
    resultProvider = (table: string, callIndex: number) => {
      if (table === "bm_events" && callIndex === 0) {
        return { data: sampleEventRows, count: 3 };
      }
      if (table === "bm_occurrences") {
        return { data: sampleOccurrences };
      }
      // Event types query (callIndex === 2)
      return {
        data: [{ event_type: "ceremony" }, { event_type: "music" }, { event_type: "workshop" }],
      };
    };

    mockFrom.mockImplementation((table: string) => {
      const idx = fromCallCount++;
      return makeChainableQuery(table, idx);
    });
  }

  it("returns 401 if not authenticated", async () => {
    const authMod = await import("@/lib/api/auth");
    vi.mocked(authMod.getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns paginated events from Supabase", async () => {
    setupDefaultMocks();

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(3);
    expect(body.pagination.totalCount).toBe(3);
    expect(body.pagination.page).toBe(1);
  });

  it("returns camelCase response fields", async () => {
    setupDefaultMocks();

    const res = await GET(makeRequest());
    const body = await res.json();
    const event = body.events[0];
    expect(event).toHaveProperty("uid");
    expect(event).toHaveProperty("eventType");
    expect(event).toHaveProperty("eventTypeAbbr");
    expect(event).toHaveProperty("hostedByCamp");
    expect(event).toHaveProperty("locatedAtArt");
    expect(event).toHaveProperty("allDay");
    expect(event).toHaveProperty("occurrences");
    // Should NOT have snake_case fields
    expect(event).not.toHaveProperty("event_type");
    expect(event).not.toHaveProperty("hosted_by_camp");
  });

  it("returns eventTypes for filter dropdown", async () => {
    setupDefaultMocks();

    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.eventTypes).toContain("ceremony");
    expect(body.eventTypes).toContain("music");
    expect(body.eventTypes).toContain("workshop");
  });

  it("returns 400 for invalid date format", async () => {
    setupDefaultMocks();

    const res = await GET(makeRequest({ date: "not-a-date" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("Invalid date format");
  });

  it("accepts valid YYYY-MM-DD date filter", async () => {
    // With date filter the route calls .from() in this order:
    //  0: bm_occurrences (date filter -- UIDs for that date)
    //  1: bm_events (main query -- uses .range())
    //  2: bm_occurrences (occurrences for returned events)
    //  3: bm_events (event types dropdown)
    resultProvider = (table: string, callIndex: number) => {
      if (table === "bm_occurrences" && callIndex === 0) {
        return { data: [{ event_uid: "evt-uid-2" }, { event_uid: "evt-uid-3" }] };
      }
      if (table === "bm_events" && callIndex === 1) {
        return { data: [sampleEventRows[1], sampleEventRows[2]], count: 2 };
      }
      if (table === "bm_occurrences") {
        return {
          data: sampleOccurrences.filter((o) => o.event_uid === "evt-uid-2" || o.event_uid === "evt-uid-3"),
        };
      }
      return { data: [{ event_type: "ceremony" }, { event_type: "workshop" }] };
    };
    mockFrom.mockImplementation((table: string) => {
      const idx = fromCallCount++;
      return makeChainableQuery(table, idx);
    });

    const res = await GET(makeRequest({ date: "2026-08-25" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(2);
    const titles = body.events.map((e: { title: string }) => e.title);
    expect(titles).toContain("Sunrise Ceremony");
    expect(titles).toContain("Yoga Flow");
  });

  it("queries bm_events table", async () => {
    setupDefaultMocks();

    await GET(makeRequest());
    expect(mockFrom).toHaveBeenCalledWith("bm_events");
  });

  it("returns 500 when events query fails", async () => {
    resultProvider = (table: string, callIndex: number) => {
      if (table === "bm_events" && callIndex === 0) {
        return { data: null, error: { message: "DB error" } };
      }
      return { data: [] };
    };
    mockFrom.mockImplementation((table: string) => {
      const idx = fromCallCount++;
      return makeChainableQuery(table, idx);
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
  });

  it("respects custom pageSize query param", async () => {
    setupDefaultMocks();

    const res = await GET(makeRequest({ pageSize: "10" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pagination.pageSize).toBe(10);
  });

  it("clamps pageSize to 100 maximum", async () => {
    setupDefaultMocks();

    const res = await GET(makeRequest({ pageSize: "999" }));
    const body = await res.json();
    expect(body.pagination.pageSize).toBe(100);
  });

  it("handles NaN page param gracefully", async () => {
    setupDefaultMocks();

    const res = await GET(makeRequest({ page: "abc" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pagination.page).toBe(1);
  });

  it("returns 500 when occurrences query fails", async () => {
    resultProvider = (table: string, callIndex: number) => {
      if (table === "bm_events" && callIndex === 0) {
        return { data: sampleEventRows, count: 3 };
      }
      if (table === "bm_occurrences") {
        return { data: null, error: { message: "Occ DB error" } };
      }
      return { data: [{ event_type: "ceremony" }] };
    };
    mockFrom.mockImplementation((table: string) => {
      const idx = fromCallCount++;
      return makeChainableQuery(table, idx);
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
  });

  // --- Branch coverage: line 43 `error || "Unauthorized"` right side ---
  it("returns 401 'Unauthorized' when auth returns no user and an empty error", async () => {
    const authMod = await import("@/lib/api/auth");
    vi.mocked(authMod.getAuthenticatedUser).mockResolvedValue(authFailure(""));

    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // --- Branch coverage: line 45 `?.substring(7) ?? ""` right side (no Authorization header) ---
  it("uses empty token when Authorization header is absent (line 45 ?? branch)", async () => {
    setupDefaultMocks();

    const request = new Request("http://localhost/api/member/playa/events", {
      method: "GET",
      // no Authorization header
    }) as unknown as NextRequest;

    const res = await GET(request);
    expect(res.status).toBe(200);
  });

  // --- Branch coverage: `if (query)` true branch + `?.toLowerCase() || ""` left branch ---
  it("filters events when q param is provided (if(query) true branch)", async () => {
    setupDefaultMocks();

    const res = await GET(makeRequest({ q: "DJ" }));
    expect(res.status).toBe(200);
    expect(orCalls[0][0]).toBe('title.ilike."%dj%",description.ilike."%dj%",hosted_by_camp.ilike."%dj%"');
  });

  it("quotes a search term containing filter-tree syntax", async () => {
    setupDefaultMocks();

    const res = await GET(makeRequest({ q: ",o;a" }));

    expect(res.status).toBe(200);
    expect(orCalls[0][0]).toBe('title.ilike."%,o;a%",description.ilike."%,o;a%",hosted_by_camp.ilike."%,o;a%"');
  });

  // --- Branch coverage: `if (eventType)` true branch ---
  it("filters events by type when type param is provided (if(eventType) true branch)", async () => {
    setupDefaultMocks();

    const res = await GET(makeRequest({ type: "music" }));
    expect(res.status).toBe(200);
  });

  // --- Branch coverage: `["__none__"]` branch when date filter returns no occurrences ---
  it("uses ['__none__'] sentinel when date has no matching occurrences (line 108 false branch)", async () => {
    resultProvider = (table: string, callIndex: number) => {
      if (table === "bm_occurrences" && callIndex === 0) {
        return { data: [] }; // No occurrences on this date → eventUidsForDate = []
      }
      if (table === "bm_events" && callIndex === 1) {
        return { data: [], count: 0 }; // __none__ → zero results
      }
      if (table === "bm_occurrences") {
        return { data: [] };
      }
      return { data: [{ event_type: "music" }] };
    };
    mockFrom.mockImplementation((table: string) => {
      const idx = fromCallCount++;
      return makeChainableQuery(table, idx);
    });

    const res = await GET(makeRequest({ date: "2099-01-01" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(0);
  });

  // --- Branch coverage: `if (eventUids.length > 0)` false branch (no events returned) ---
  it("skips occurrences fetch when events list is empty (line 139 false branch)", async () => {
    resultProvider = (table: string) => {
      if (table === "bm_events") {
        return { data: [], count: 0 };
      }
      return { data: [{ event_type: "music" }] };
    };
    mockFrom.mockImplementation((table: string) => {
      const idx = fromCallCount++;
      return makeChainableQuery(table, idx);
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(0);
    // bm_occurrences should only be called for event types (not for occurrence fetch)
  });

  // --- Branch coverage: `occurrencesByEvent.get(uid) ?? []` left branch (multiple occurrences same event) ---
  it("groups multiple occurrences for same event_uid (line 153 ?? left branch)", async () => {
    const multiOccurrences = [
      {
        event_uid: "evt-uid-1",
        start_time: "2026-08-26T22:00:00Z",
        end_time: "2026-08-27T02:00:00Z",
        date: "2026-08-26",
      },
      {
        event_uid: "evt-uid-1",
        start_time: "2026-08-27T22:00:00Z",
        end_time: "2026-08-28T02:00:00Z",
        date: "2026-08-27",
      },
    ];

    resultProvider = (table: string, callIndex: number) => {
      if (table === "bm_events" && callIndex === 0) {
        return { data: [sampleEventRows[0]], count: 1 };
      }
      if (table === "bm_occurrences") {
        return { data: multiOccurrences };
      }
      return { data: [{ event_type: "music" }] };
    };
    mockFrom.mockImplementation((table: string) => {
      const idx = fromCallCount++;
      return makeChainableQuery(table, idx);
    });

    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body.events[0].occurrences).toHaveLength(2);
  });

  // --- Branch coverage: occurrence date query fails (line 75-78 occError branch) ---
  it("returns 500 when occurrence date filter query fails (line 75 branch)", async () => {
    resultProvider = (table: string, callIndex: number) => {
      if (table === "bm_occurrences" && callIndex === 0) {
        return { data: null, error: { message: "Occ date filter error" } };
      }
      return { data: [] };
    };
    mockFrom.mockImplementation((table: string) => {
      const idx = fromCallCount++;
      return makeChainableQuery(table, idx);
    });

    const res = await GET(makeRequest({ date: "2026-08-25" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch playa events");
  });

  // --- Branch coverage: e.all_day ?? false right side (all_day is null) ---
  it("uses false for allDay when all_day is null (line 186 ?? false right branch)", async () => {
    const eventWithNullAllDay = { ...sampleEventRows[0], all_day: null };
    resultProvider = (table: string, callIndex: number) => {
      if (table === "bm_events" && callIndex === 0) {
        return { data: [eventWithNullAllDay], count: 1 };
      }
      if (table === "bm_occurrences") {
        return { data: [sampleOccurrences[0]] };
      }
      return { data: [{ event_type: "music" }] };
    };
    mockFrom.mockImplementation((table: string) => {
      const idx = fromCallCount++;
      return makeChainableQuery(table, idx);
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events[0].allDay).toBe(false);
  });

  // --- Branch coverage: occurrencesByEvent.get(e.uid) ?? [] right side at final map (no occurrences for event) ---
  it("returns empty occurrences array for event with no matching occurrences (line 187 ?? [] right branch)", async () => {
    const eventNoOcc = {
      uid: "evt-no-occ",
      title: "Silent Event",
      description: null,
      event_type: null,
      event_type_abbr: null,
      hosted_by_camp: null,
      located_at_art: null,
      url: null,
      all_day: false,
    };
    resultProvider = (table: string, callIndex: number) => {
      if (table === "bm_events" && callIndex === 0) {
        return { data: [eventNoOcc], count: 1 };
      }
      if (table === "bm_occurrences") {
        return { data: [] }; // No occurrences for this event
      }
      return { data: [] };
    };
    mockFrom.mockImplementation((table: string) => {
      const idx = fromCallCount++;
      return makeChainableQuery(table, idx);
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events[0].occurrences).toEqual([]);
  });

  // --- Branch coverage: if (typeError) true branch (event types query fails, logged but not fatal) ---
  it("still returns 200 when event types query fails (line 170-172 typeError branch)", async () => {
    let callIdx = 0;
    resultProvider = (table: string) => {
      const idx = callIdx++;
      if (table === "bm_events" && idx === 0) {
        return { data: sampleEventRows, count: 3 };
      }
      if (table === "bm_occurrences") {
        return { data: sampleOccurrences };
      }
      // Event types query (bm_events, second call) — simulate error
      return { data: null, error: { message: "event types query failed" } };
    };
    mockFrom.mockImplementation((table: string) => {
      const idx = fromCallCount++;
      return makeChainableQuery(table, idx);
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    // eventTypes should be empty since the query failed
    expect(body.eventTypes).toEqual([]);
  });

  // --- Branch coverage: line 80 occRows ?? [] when date filter returns null data (no error) ---
  it("covers occRows ?? [] fallback when date filter occurrence query returns null data (line 80)", async () => {
    resultProvider = (table: string, callIndex: number) => {
      if (table === "bm_occurrences" && callIndex === 0) {
        return { data: null }; // null data, no error → covers ?? [] arm
      }
      if (table === "bm_events" && callIndex === 1) {
        return { data: [], count: 0 };
      }
      if (table === "bm_occurrences") {
        return { data: [] };
      }
      return { data: [] };
    };
    mockFrom.mockImplementation((table: string) => {
      const idx = fromCallCount++;
      return makeChainableQuery(table, idx);
    });

    const res = await GET(makeRequest({ date: "2026-08-25" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(0); // eventUidsForDate = [] → __none__ sentinel → 0 results
  });

  // --- Branch coverage: line 121 rawEventRows ?? [] when events query returns null data (no error) ---
  it("covers rawEventRows ?? [] fallback when events query returns null data (lines 121-133)", async () => {
    resultProvider = (table: string, callIndex: number) => {
      if (table === "bm_events" && callIndex === 0) {
        return { data: null }; // null data, no error → covers ?? [] arm
      }
      return { data: [] };
    };
    mockFrom.mockImplementation((table: string) => {
      const idx = fromCallCount++;
      return makeChainableQuery(table, idx);
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events).toHaveLength(0);
  });

  // --- Branch coverage: line 151 rawOccRows ?? [] when occurrence query returns null data (no error) ---
  it("covers rawOccRows ?? [] fallback when occurrences-for-events query returns null data (line 151)", async () => {
    resultProvider = (table: string, callIndex: number) => {
      if (table === "bm_events" && callIndex === 0) {
        return { data: [sampleEventRows[0]], count: 1 };
      }
      if (table === "bm_occurrences" && callIndex === 1) {
        return { data: null }; // null data, no error → covers ?? [] arm on rawOccRows
      }
      return { data: [{ event_type: "music" }] };
    };
    mockFrom.mockImplementation((table: string) => {
      const idx = fromCallCount++;
      return makeChainableQuery(table, idx);
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.events[0].occurrences).toEqual([]); // No occurrences since rawOccRows was null
  });

  // --- Branch coverage: lines 201-202 catch block ---
  it("returns 500 when an unexpected error is thrown (lines 201-202 catch branch)", async () => {
    mockFrom.mockImplementation(() => {
      throw new Error("Unexpected DB failure");
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch playa events");
  });
});
