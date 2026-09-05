import { McpServer } from "@modelcontextprotocol/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockListBmEvents = vi.fn();
const mockBmPlayaStats = vi.fn();
const mockListBmArt = vi.fn();
const mockListBmCamps = vi.fn();
const mockGetBmEventByUid = vi.fn();
const mockGetBmArtByUid = vi.fn();
const mockListCamps = vi.fn();
const mockListListings = vi.fn();
const mockGetListingById = vi.fn();
const mockGetCampBySlug = vi.fn();
const mockGetPackingTemplate = vi.fn();
const mockListSimilarBmCamps = vi.fn();
const mockListSimilarBmEvents = vi.fn();

/** Shape a `listBm*` result; `availability: ok` keeps the empty-state note out of the way. */
function page(items: unknown[]) {
  return { items, total: items.length, availability: { state: "ok" } };
}

vi.mock("@playa-os/db", () => ({
  SHELTER_TYPES: ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"],
  currentBmYear: () => 2026,
  describeAvailability: (
    availability: {
      state: "ok" | "not_published" | "sync_failing" | "never_synced";
      fallback?: { year: number; count: number } | null;
    },
    resource: "camp" | "art" | "event",
    year: number,
  ) => {
    if (availability.state === "ok") return null;
    const noun = resource === "camp" ? "camps" : resource === "art" ? "art installations" : "events";
    const offer = availability.fallback
      ? ` In ${availability.fallback.year} there were ${availability.fallback.count.toLocaleString("en-US")}.`
      : "";
    switch (availability.state) {
      case "not_published":
        return `No ${year} ${noun} have been published yet — Burning Man typically publishes these closer to the event.${offer}`;
      case "sync_failing":
        return `We could not refresh ${year} ${noun} from Burning Man on the last attempt, so this list may be incomplete.${offer}`;
      case "never_synced":
        return `We have not fetched ${year} ${noun} from Burning Man yet.${offer}`;
    }
  },
  describeSimilarAvailability: (
    availability: { state: "ok" | "seed_not_found" | "seed_not_embedded" | "no_neighbours" },
    resource: "camp" | "event",
    seedUid: string,
    year: number,
  ) => {
    if (availability.state === "ok") return null;
    const noun = resource === "camp" ? "camp" : "event";
    switch (availability.state) {
      case "seed_not_found":
        return `No ${year} ${noun} matches uid ${seedUid}. Check the uid, or try a different year — the same ${noun} can recur across years under a different row.`;
      case "seed_not_embedded":
        return `That ${noun} has not been indexed for similarity yet, so we cannot compare it. Indexing runs hourly; try again shortly.`;
      case "no_neighbours":
        return `Nothing else in ${year} has been indexed for similarity yet, so there is nothing to compare against.`;
    }
  },
  listBmEvents: (...args: unknown[]) => mockListBmEvents(...args),
  bmPlayaStats: (...args: unknown[]) => mockBmPlayaStats(...args),
  listBmArt: (...args: unknown[]) => mockListBmArt(...args),
  listBmCamps: (...args: unknown[]) => mockListBmCamps(...args),
  getBmEventByUid: (...args: unknown[]) => mockGetBmEventByUid(...args),
  getBmArtByUid: (...args: unknown[]) => mockGetBmArtByUid(...args),
  listPublicCamps: (...args: unknown[]) => mockListCamps(...args),
  listPublicListings: (...args: unknown[]) => mockListListings(...args),
  getPublicListingById: (...args: unknown[]) => mockGetListingById(...args),
  getPublicCampBySlug: (...args: unknown[]) => mockGetCampBySlug(...args),
  getPackingTemplate: (...args: unknown[]) => mockGetPackingTemplate(...args),
  listSimilarBmCamps: (...args: unknown[]) => mockListSimilarBmCamps(...args),
  listSimilarBmEvents: (...args: unknown[]) => mockListSimilarBmEvents(...args),
}));

import { registerPublicTools } from "./public";

type ToolResult = {
  content: Array<{ text: string }>;
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
};

function makeServer(): McpServer {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerPublicTools(server);
  return server;
}

async function callTool(server: McpServer, name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
  const handlers = (
    server as unknown as { _registeredTools: Record<string, { handler: (args: unknown) => Promise<ToolResult> }> }
  )._registeredTools;
  return handlers[name].handler(args);
}

function parse(result: ToolResult): Record<string, unknown> {
  return JSON.parse(result.content[0].text);
}

describe("public MCP tools", () => {
  it("passes eventType/day/hour-window/limit filters through to listBmEvents (PLA-1016)", async () => {
    mockListBmEvents.mockResolvedValue({ items: [], total: 0, availability: { state: "ok" } });
    await callTool(makeServer(), "playaos_list_events", {
      eventType: "Music/Party",
      day: "2026-09-01",
      startHourFrom: 22,
      startHourTo: 2,
      limit: 10,
    });
    expect(mockListBmEvents).toHaveBeenCalledWith(
      expect.objectContaining({
        year: 2026,
        eventType: "Music/Party",
        day: "2026-09-01",
        startHourFrom: 22,
        startHourTo: 2,
        limit: 10,
      }),
    );
  });

  it("rejects half an hour-window (from without to)", async () => {
    mockListBmEvents.mockResolvedValue({ items: [], total: 0, availability: { state: "ok" } });
    const r = await callTool(makeServer(), "playaos_list_events", { startHourFrom: 22 });
    expect(r.isError).toBe(true);
    expect(mockListBmEvents).not.toHaveBeenCalled();
  });

  it("rejects half an hour-window (to without from)", async () => {
    mockListBmEvents.mockResolvedValue({ items: [], total: 0, availability: { state: "ok" } });
    const r = await callTool(makeServer(), "playaos_list_events", { startHourTo: 2 });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/startHourFrom and startHourTo must be provided together/i);
    expect(mockListBmEvents).not.toHaveBeenCalled();
  });

  it("rejects an empty hour-window when from equals to", async () => {
    mockListBmEvents.mockResolvedValue({ items: [], total: 0, availability: { state: "ok" } });
    const r = await callTool(makeServer(), "playaos_list_events", { startHourFrom: 22, startHourTo: 22 });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/must differ/i);
    expect(mockListBmEvents).not.toHaveBeenCalled();
  });

  it("playaos_playa_stats returns aggregates + note, no widget meta", async () => {
    mockBmPlayaStats.mockResolvedValue({
      year: 2026,
      totals: { events: 2326, camps: 1195, art: 328 },
      eventTypes: [{ label: "Music/Party", count: 604 }],
      startHours: [{ hour: 17, count: 556 }],
      topHostCamps: [{ name: "Center Camp", events: 28 }],
      availability: { state: "ok" },
    });
    const r = await callTool(makeServer(), "playaos_playa_stats", {});
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toMatchObject({
      year: 2026,
      totals: { events: 2326, camps: 1195, art: 328 },
      eventTypes: [{ label: "Music/Party", count: 604 }],
      note: null,
    });
    // Plain structured data for the model — no ChatGPT widget metadata.
    expect(r._meta?.["openai/outputTemplate"]).toBeUndefined();
  });

  let server: McpServer;

  beforeEach(() => {
    vi.clearAllMocks();
    server = makeServer();
  });

  it("registers the public gift-layer tools plus the Deep Research search/fetch pair", () => {
    const names = Object.keys(
      (server as unknown as { _registeredTools: Record<string, unknown> })._registeredTools,
    ).sort();
    expect(names).toEqual([
      "fetch",
      "playaos_get_packing_template",
      "playaos_list_art",
      "playaos_list_bm_camps",
      "playaos_list_camp_directory",
      "playaos_list_events",
      "playaos_playa_stats",
      "playaos_search_listings",
      "playaos_similar_camps",
      "playaos_similar_events",
      "search",
    ]);
  });

  it("marks every tool as requiring the supported OAuth scopes", () => {
    const tools = (
      server as unknown as {
        _registeredTools: Record<string, { _meta?: { securitySchemes?: unknown } }>;
      }
    )._registeredTools;

    for (const tool of Object.values(tools)) {
      expect(tool._meta?.securitySchemes).toEqual([{ type: "oauth2", scopes: ["openid", "profile", "email"] }]);
    }
  });

  it("search returns {results} as structuredContent + JSON text, without widget meta", async () => {
    mockListBmEvents.mockResolvedValue(page([{ uid: "e1", title: "Yoga", url: "https://bm/e1", year: 2026 }]));
    mockListBmArt.mockResolvedValue(page([]));
    mockListCamps.mockResolvedValue([]);
    mockListListings.mockResolvedValue([]);
    const result = await callTool(server, "search", { query: "yoga" });
    expect(result._meta).toBeUndefined();
    expect(result.structuredContent).toEqual(parse(result));
    const value = parse(result) as { results: Array<{ id: string; title: string; url: string }> };
    expect(value.results).toContainEqual({ id: "event:e1", title: "Yoga", url: "https://bm/e1" });
  });

  it("fetch resolves a listing and returns the Deep Research document shape", async () => {
    mockGetListingById.mockResolvedValue({
      id: "l1",
      category: "for_sale",
      subcategory: null,
      title: "Bike",
      body: "A good bike",
      price: null,
      location: null,
      createdAt: null,
    });
    const result = await callTool(server, "fetch", { id: "listing:l1" });
    const value = parse(result) as { id: string; title: string; text: string; url: string; metadata: unknown };
    expect(value.id).toBe("listing:l1");
    expect(value.title).toBe("Bike");
    expect(value.url).toBe("https://playaos.app/marketplace/l1");
    expect(result.structuredContent).toEqual(value);
  });

  it("fetch surfaces a sanitized not-found error for an unknown id", async () => {
    mockGetBmEventByUid.mockResolvedValue(null);
    const result = await callTool(server, "fetch", { id: "event:nope" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/not found/i);
  });

  it("playaos_list_events returns events + total and pushes the query into SQL", async () => {
    mockListBmEvents.mockResolvedValue(
      page([
        { uid: "e1", title: "Sunrise Yoga", hostedByCampName: "Zen", year: 2026 },
        { uid: "e2", title: "Bass Drop", hostedByCampName: "Sound", year: 2026 },
      ]),
    );

    const all = parse(await callTool(server, "playaos_list_events"));
    expect((all.events as unknown[]).length).toBe(2);
    expect(all.total).toBe(2);

    // Filtering moved into Postgres FTS, so the contract worth asserting is that
    // the term reaches the query layer — not that the tool filters in memory.
    await callTool(server, "playaos_list_events", { query: "yoga" });
    expect(mockListBmEvents).toHaveBeenLastCalledWith(expect.objectContaining({ query: "yoga", year: 2026 }));
  });

  it("asks the query layer for at most 50 rows while reporting the true total", async () => {
    mockListBmEvents.mockResolvedValue({
      items: Array.from({ length: 50 }, (_, i) => ({ uid: `e${i}`, title: `Event ${i}`, year: 2026 })),
      total: 120,
      availability: { state: "ok" },
    });
    const r = parse(await callTool(server, "playaos_list_events"));
    expect((r.events as unknown[]).length).toBe(50);
    // total is the full match count from the window function, not the page size.
    expect(r.total).toBe(120);
    expect(mockListBmEvents).toHaveBeenCalledWith(expect.objectContaining({ limit: 50 }));
  });

  it("surfaces a note instead of a bare empty list when a year is unpublished", async () => {
    mockListBmEvents.mockResolvedValue({
      items: [],
      total: 0,
      availability: { state: "not_published", lastCheckedAt: null, fallback: null },
    });
    const r = parse(await callTool(server, "playaos_list_events"));
    expect(r.events).toEqual([]);
    expect(r.note).toBe(
      "No 2026 events have been published yet — Burning Man typically publishes these closer to the event.",
    );
  });

  it("no public list/search tool drives a ChatGPT widget — a list of rows is not a widget", async () => {
    mockListBmEvents.mockResolvedValue(page([]));
    mockListBmArt.mockResolvedValue(page([]));
    mockListBmCamps.mockResolvedValue(page([]));
    mockListCamps.mockResolvedValue([]);
    mockListListings.mockResolvedValue([]);
    mockGetPackingTemplate.mockResolvedValue([]);

    mockListSimilarBmCamps.mockResolvedValue({ items: [], availability: { state: "ok" } });
    mockListSimilarBmEvents.mockResolvedValue({ items: [], availability: { state: "ok" } });

    const listTools = [
      "playaos_list_events",
      "playaos_list_art",
      "playaos_get_packing_template",
      "playaos_list_camp_directory",
      "playaos_search_listings",
      "playaos_list_bm_camps",
      "playaos_similar_camps",
      "playaos_similar_events",
    ];

    for (const tool of listTools) {
      const args = tool === "playaos_similar_camps" || tool === "playaos_similar_events" ? { uid: "seed-1" } : {};
      const result = await callTool(server, tool, args);
      expect(result.isError, tool).toBeFalsy();
      expect(result._meta?.["openai/outputTemplate"], tool).toBeUndefined();
      expect(result._meta?.ui, tool).toBeUndefined();
      expect(result.structuredContent, tool).toBeUndefined();
    }
  });

  it("playaos_list_art passes the query through to full-text search", async () => {
    mockListBmArt.mockResolvedValue(page([{ uid: "a2", name: "Lotus", artist: "Y", year: 2026 }]));
    const r = parse(await callTool(server, "playaos_list_art", { query: "lotus" }));
    expect((r.art as Array<{ uid: string }>).map((a) => a.uid)).toEqual(["a2"]);
    expect(mockListBmArt).toHaveBeenCalledWith(expect.objectContaining({ query: "lotus" }));
  });

  it("playaos_list_bm_camps narrows to camps accepting new members when asked", async () => {
    mockListBmCamps.mockResolvedValue(page([{ uid: "c1", name: "Camp Contact", acceptingCampers: true }]));
    const r = parse(await callTool(server, "playaos_list_bm_camps", { accepting_campers: true }));
    expect((r.camps as Array<{ uid: string }>).map((c) => c.uid)).toEqual(["c1"]);
    expect(mockListBmCamps).toHaveBeenCalledWith(expect.objectContaining({ acceptingCampersOnly: true }));
  });

  it("playaos_get_packing_template returns the canonical categories", async () => {
    mockGetPackingTemplate.mockResolvedValue([
      { category: "Shelter", name: "Tent", notes: null, slug: "shelter-tent", shelters: [], sortOrder: 0 },
    ]);
    const r = parse(await callTool(server, "playaos_get_packing_template"));
    expect((r.categories as Array<{ name: string }>)[0].name).toBe("Shelter");
  });

  it("playaos_get_packing_template passes the shelter filter through to getPackingTemplate", async () => {
    mockGetPackingTemplate.mockResolvedValue([]);
    await callTool(server, "playaos_get_packing_template", { shelter: "rv" });
    expect(mockGetPackingTemplate).toHaveBeenCalledWith("rv");
  });

  it("playaos_list_camp_directory passes community + query filters through", async () => {
    mockListCamps.mockResolvedValue([{ id: "o1", name: "Camp X", slug: "camp-x" }]);
    const r = parse(await callTool(server, "playaos_list_camp_directory", { community: "brc", query: "x" }));
    expect((r.camps as unknown[]).length).toBe(1);
    expect(r.total).toBe(1);
    expect(mockListCamps).toHaveBeenCalledWith({ communitySlug: "brc", query: "x" });
  });

  it("caps camp-directory results at 50 but reports the true total", async () => {
    mockListCamps.mockResolvedValue(
      Array.from({ length: 75 }, (_, i) => ({ id: `o${i}`, name: `Camp ${i}`, slug: `c${i}` })),
    );
    const r = parse(await callTool(server, "playaos_list_camp_directory"));
    expect((r.camps as unknown[]).length).toBe(50);
    expect(r.total).toBe(75);
  });

  it("playaos_search_listings passes query + category through to the marketplace query", async () => {
    mockListListings.mockResolvedValue([{ id: "l1", title: "Bike", category: "for_sale" }]);
    const r = parse(await callTool(server, "playaos_search_listings", { query: "bike", category: "for_sale" }));
    expect((r.listings as unknown[]).length).toBe(1);
    expect(mockListListings).toHaveBeenCalledWith({ query: "bike", category: "for_sale", limit: 50 });
  });

  it("playaos_similar_camps passes uid/year/limit through and returns compact cards", async () => {
    mockListSimilarBmCamps.mockResolvedValue({
      items: [{ uid: "c2", name: "Neighbor Camp", score: 0.91, why: "Both host sunrise yoga" }],
      availability: { state: "ok" },
    });

    const r = parse(await callTool(server, "playaos_similar_camps", { uid: "c1", year: 2025, limit: 5 }));

    expect(mockListSimilarBmCamps).toHaveBeenCalledWith({ year: 2025, seedUid: "c1", limit: 5 });
    expect(r.camps).toEqual([{ uid: "c2", name: "Neighbor Camp", score: 0.91, why: "Both host sunrise yoga" }]);
    expect(r.total).toBe(1);
    expect(r.year).toBe(2025);
    expect(r.note).toBeNull();
  });

  it("playaos_similar_events returns compact cards with camp/score/why projection", async () => {
    mockListSimilarBmEvents.mockResolvedValue({
      items: [
        {
          uid: "ev2",
          title: "Sunrise Yoga",
          hostedByCampName: "Neighbor Camp",
          score: 0.88,
          why: "Both host sunrise yoga",
        },
      ],
      availability: { state: "ok" },
    });

    const r = parse(await callTool(server, "playaos_similar_events", { uid: "e1", year: 2025, limit: 5 }));

    expect(mockListSimilarBmEvents).toHaveBeenCalledWith({ year: 2025, seedUid: "e1", limit: 5 });
    expect(r.events).toEqual([
      { uid: "ev2", title: "Sunrise Yoga", camp: "Neighbor Camp", score: 0.88, why: "Both host sunrise yoga" },
    ]);
    expect(r.total).toBe(1);
    expect(r.year).toBe(2025);
    expect(r.note).toBeNull();
  });

  it("playaos_similar_events surfaces a note when the seed has no neighbours", async () => {
    mockListSimilarBmEvents.mockResolvedValue({
      items: [],
      availability: { state: "no_neighbours" },
    });

    const r = parse(await callTool(server, "playaos_similar_events", { uid: "e1" }));

    expect(mockListSimilarBmEvents).toHaveBeenCalledWith({ year: 2026, seedUid: "e1", limit: 10 });
    expect(r.events).toEqual([]);
    expect(r.note).toBe(
      "Nothing else in 2026 has been indexed for similarity yet, so there is nothing to compare against.",
    );
  });
});

describe("playaos_get_packing_template shelter filter", () => {
  it("accepts an optional shelter argument", async () => {
    const server = makeServer();
    const r = parse(await callTool(server, "playaos_get_packing_template", { shelter: "shiftpod" }));
    expect(r).toBeTruthy();
  });

  it("rejects a shelter value outside the allowed set rather than silently ignoring it", async () => {
    // Silently ignoring a bad value returns an unfiltered list that the caller
    // believes is filtered — the failure is invisible at the call site.
    const server = makeServer();
    const r = parse(await callTool(server, "playaos_get_packing_template", { shelter: "castle" }));
    expect(JSON.stringify(r)).toMatch(/shelter/i);
  });
});
