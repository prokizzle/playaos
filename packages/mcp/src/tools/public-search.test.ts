import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockListBmEvents = vi.fn();
const mockListBmArt = vi.fn();
const mockListBmCamps = vi.fn();
const mockListVehicles = vi.fn();
const mockGetBmRecord = vi.fn();
const mockGetBmEventByUid = vi.fn();
const mockGetBmArtByUid = vi.fn();
const mockListCamps = vi.fn();
const mockListListings = vi.fn();
const mockGetListingById = vi.fn();
const mockGetCampBySlug = vi.fn();

/** Shape a `listBm*` page result. */
function page(items: unknown[]) {
  return { items, total: items.length, availability: { state: "ok" } };
}

vi.mock("@playa-os/db", () => ({
  listBmEvents: (...args: unknown[]) => mockListBmEvents(...args),
  listBmArt: (...args: unknown[]) => mockListBmArt(...args),
  getBmEventByUid: (...args: unknown[]) => mockGetBmEventByUid(...args),
  getBmArtByUid: (...args: unknown[]) => mockGetBmArtByUid(...args),
  listPublicCamps: (...args: unknown[]) => mockListCamps(...args),
  listPublicListings: (...args: unknown[]) => mockListListings(...args),
  getPublicListingById: (...args: unknown[]) => mockGetListingById(...args),
  getPublicCampBySlug: (...args: unknown[]) => mockGetCampBySlug(...args),
}));

vi.mock("./burning-man.js", () => ({
  listBmCamps: (...args: unknown[]) => mockListBmCamps(...args),
  listBmMutantVehicles: (...args: unknown[]) => mockListVehicles(...args),
  getBmRecordByUid: (...args: unknown[]) => mockGetBmRecord(...args),
  listBmEvents: (...args: unknown[]) => mockListBmEvents(...args),
  listBmArt: (...args: unknown[]) => mockListBmArt(...args),
  getBmEventByUid: (...args: unknown[]) => mockGetBmEventByUid(...args),
  getBmArtByUid: (...args: unknown[]) => mockGetBmArtByUid(...args),
}));

import { fetchResource, searchResources } from "./public-search";

beforeEach(() => {
  vi.setSystemTime(new Date("2026-08-30T00:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("searchResources", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListBmEvents.mockResolvedValue(page([]));
    mockListBmArt.mockResolvedValue(page([]));
    mockListBmCamps.mockReset().mockResolvedValue(page([]));
    mockListVehicles.mockReset().mockResolvedValue(page([]));
    mockListCamps.mockResolvedValue([]);
    mockListListings.mockResolvedValue([]);
  });

  it("merges + maps results from all four sources into {id,title,url}", async () => {
    mockListBmEvents.mockResolvedValue(page([{ uid: "e1", title: "Sunrise Yoga", url: "https://bm/events/e1" }]));
    mockListBmArt.mockResolvedValue(page([{ uid: "a1", name: "Temple", url: "https://bm/art/a1" }]));
    mockListCamps.mockResolvedValue([
      {
        id: "o1",
        name: "Camp X",
        slug: "camp-x",
        tagline: null,
        description: null,
        logoUrl: null,
        heroUrl: null,
        community: null,
      },
    ]);
    mockListListings.mockResolvedValue([
      {
        id: "l1",
        category: "for_sale",
        subcategory: null,
        title: "Bike",
        body: "b",
        price: null,
        location: null,
        createdAt: null,
      },
    ]);

    const { results } = await searchResources("");

    expect(results).toEqual(
      expect.arrayContaining([
        { id: "event:2026:e1", title: "Sunrise Yoga", url: "https://bm/events/e1" },
        { id: "art:2026:a1", title: "Temple", url: "https://bm/art/a1" },
        { id: "camp:camp-x", title: "Camp X", url: "https://camp-x.playaos.app" },
        { id: "listing:l1", title: "Bike", url: "https://playaos.app/marketplace/l1" },
      ]),
    );
    expect(results).toHaveLength(4);
  });

  it("preserves directory and marketplace hits when Burning Man sources are unavailable", async () => {
    mockListBmEvents.mockRejectedValue(new Error("provider unavailable"));
    mockListBmArt.mockRejectedValue(new Error("provider unavailable"));
    mockListCamps.mockResolvedValue([{ slug: "wafflecamp", name: "Wafflecamp" }]);
    mockListListings.mockResolvedValue([{ id: "bike", title: "Bike" }]);
    const result = await searchResources("waffles");
    expect(result.results.map((hit) => hit.id)).toEqual(["camp:wafflecamp", "listing:bike"]);
    expect(result.dataStatus).toMatchObject({ events: { state: "unavailable" }, art: { state: "unavailable" } });
  });

  it("distinguishes unavailable sources from a successful empty search", async () => {
    mockListBmEvents.mockRejectedValue(new Error("provider unavailable"));
    const result = await searchResources("no matches");
    expect(result.results).toEqual([]);
    expect(result.dataStatus).toMatchObject({ events: { state: "unavailable" }, art: { state: "ok" } });
  });

  it("falls back to an empty url when an event/art record has no url", async () => {
    mockListBmEvents.mockResolvedValue(page([{ uid: "e1", title: "No URL Event", url: null }]));

    const { results } = await searchResources("");
    expect(results).toContainEqual({ id: "event:2026:e1", title: "No URL Event", url: "" });
  });

  it("passes keyword queries to the cached Burning Man adapter", async () => {
    // The adapter owns cached filtering; Deep Research forwards the search term.
    mockListBmEvents.mockResolvedValue(page([{ uid: "e1", title: "Sunrise Yoga", url: "" }]));
    mockListBmArt.mockResolvedValue(page([{ uid: "a1", name: "Yoga Sculpture", url: "" }]));

    const { results } = await searchResources("YOGA");

    expect(results.map((r) => r.id).sort()).toEqual(["art:2026:a1", "event:2026:e1"]);
    expect(mockListBmEvents).toHaveBeenCalledWith(expect.objectContaining({ query: "yoga" }));
    expect(mockListBmArt).toHaveBeenCalledWith(expect.objectContaining({ query: "yoga" }));
  });

  it("passes the query + a per-source limit through to camps + listings", async () => {
    await searchResources("bike");
    expect(mockListCamps).toHaveBeenCalledWith({ query: "bike", limit: expect.any(Number) });
    expect(mockListListings).toHaveBeenCalledWith({ query: "bike", limit: expect.any(Number) });
  });

  it("caps merged results at 50 total", async () => {
    const many = (prefix: string) =>
      Array.from({ length: 40 }, (_, i) => ({
        uid: `${prefix}${i}`,
        title: `T${i}`,
        name: `T${i}`,
        url: "",
      }));
    mockListBmEvents.mockResolvedValue(page(many("e")));
    mockListBmArt.mockResolvedValue(page(many("a")));
    mockListBmCamps.mockResolvedValue(page(many("c")));
    mockListVehicles.mockResolvedValue(page(many("v")));
    mockListCamps.mockResolvedValue(
      Array.from({ length: 40 }, (_, i) => ({
        id: `o${i}`,
        name: `C${i}`,
        slug: `c${i}`,
        tagline: null,
        description: null,
        logoUrl: null,
        heroUrl: null,
        community: null,
      })),
    );
    mockListListings.mockResolvedValue(
      Array.from({ length: 40 }, (_, i) => ({
        id: `l${i}`,
        category: "for_sale",
        subcategory: null,
        title: `L${i}`,
        body: "b",
        price: null,
        location: null,
        createdAt: null,
      })),
    );

    const { results } = await searchResources("");
    expect(results).toHaveLength(50);
  });
});

describe("fetchResource", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListBmEvents.mockResolvedValue(page([]));
    mockListBmArt.mockResolvedValue(page([]));
    mockListBmCamps.mockReset().mockResolvedValue(page([]));
    mockListVehicles.mockReset().mockResolvedValue(page([]));
    mockListCamps.mockResolvedValue([]);
    mockListListings.mockResolvedValue([]);
    mockGetListingById.mockResolvedValue(null);
    mockGetCampBySlug.mockResolvedValue(null);
  });

  it("routes event:<year>:<uid> and resolves the record", async () => {
    mockGetBmEventByUid.mockResolvedValue({
      uid: "e1",
      title: "Sunrise Yoga",
      description: "Stretch at dawn",
      url: "https://bm/e1",
      hostedByCampName: "Zen",
      locatedAtArtName: null,
      otherLocation: null,
      eventType: null,
      year: 2026,
      occurrenceSet: [],
    });

    const doc = await fetchResource("event:2026:e1");
    expect(doc.id).toBe("event:2026:e1");
    expect(doc.title).toBe("Sunrise Yoga");
    expect(doc.url).toBe("https://bm/e1");
    expect(doc.text).toContain("Sunrise Yoga");
    expect(doc.text).toContain("Stretch at dawn");
    expect(doc.metadata).toMatchObject({ type: "event", hosted_by_camp: "Zen" });
  });

  it("routes art:<year>:<uid> and resolves the record", async () => {
    mockGetBmArtByUid.mockResolvedValue({
      uid: "a1",
      name: "Temple",
      artist: "Ada",
      hometown: null,
      description: "A big one",
      locationString: null,
      images: [],
      url: "https://bm/a1",
      year: 2026,
    });

    const doc = await fetchResource("art:2026:a1");
    expect(doc.id).toBe("art:2026:a1");
    expect(doc.title).toBe("Temple");
    expect(doc.url).toBe("https://bm/a1");
    expect(doc.metadata).toMatchObject({ type: "art", artist: "Ada" });
  });

  it("routes camp:<slug> through getPublicCampBySlug and resolves the record", async () => {
    mockGetCampBySlug.mockResolvedValue({
      id: "o1",
      name: "Camp X",
      slug: "camp-x",
      tagline: "Fun",
      description: "We camp",
      logoUrl: null,
      heroUrl: null,
      community: { name: "BRC", slug: "brc" },
    });

    const doc = await fetchResource("camp:camp-x");
    expect(mockGetCampBySlug).toHaveBeenCalledWith("camp-x");
    expect(doc.id).toBe("camp:camp-x");
    expect(doc.title).toBe("Camp X");
    expect(doc.url).toBe("https://camp-x.playaos.app");
    expect(doc.metadata).toMatchObject({ type: "camp", slug: "camp-x" });
  });

  it("throws when getPublicCampBySlug returns null", async () => {
    mockGetCampBySlug.mockResolvedValue(null);
    await expect(fetchResource("camp:missing")).rejects.toThrow(/not found/i);
  });

  it("routes listing:<id> and resolves the record", async () => {
    mockGetListingById.mockResolvedValue({
      id: "l1",
      category: "for_sale",
      subcategory: "bikes",
      title: "Bike",
      body: "A good bike",
      price: 100,
      location: "9:00",
      createdAt: null,
    });

    const doc = await fetchResource("listing:l1");
    expect(mockGetListingById).toHaveBeenCalledWith("l1");
    expect(doc.id).toBe("listing:l1");
    expect(doc.title).toBe("Bike");
    expect(doc.url).toBe("https://playaos.app/marketplace/l1");
    expect(doc.text).toContain("A good bike");
    expect(doc.metadata).toMatchObject({ type: "listing", category: "for_sale" });
  });

  it("throws on an unknown type prefix", async () => {
    await expect(fetchResource("widget:x")).rejects.toThrow();
  });

  it("throws on a malformed id (no prefix)", async () => {
    await expect(fetchResource("no-prefix")).rejects.toThrow();
  });

  it("throws when the record is not found", async () => {
    mockGetBmEventByUid.mockResolvedValue(null);
    await expect(fetchResource("event:missing")).rejects.toThrow(/not found/i);
  });
});

describe("official camp and vehicle Deep Research", () => {
  beforeEach(() => {
    for (const m of [mockListBmEvents, mockListBmArt, mockListBmCamps, mockListVehicles])
      m.mockReset().mockResolvedValue(page([]));
    mockListCamps.mockResolvedValue([]);
    mockListListings.mockResolvedValue([]);
    mockGetBmRecord.mockReset();
  });
  it("includes official camps and vehicles without colliding with PlayaOS camp IDs", async () => {
    mockListBmCamps.mockResolvedValue(page([{ uid: "official", name: "Official camp", url: null }]));
    mockListVehicles.mockResolvedValue(page([{ uid: "vehicle", name: "Tortoise", url: "https://example.com" }]));
    const result = await searchResources("tortoise", 2026);
    expect(result.results).toEqual(
      expect.arrayContaining([
        { id: "bm-camp:2026:official", title: "Official camp", url: "" },
        { id: "mv:2026:vehicle", title: "Tortoise", url: "https://example.com" },
      ]),
    );
    expect(result.dataStatus).toMatchObject({ bmCamps: { state: "ok" }, mutantVehicles: { state: "ok" } });
  });
  it.each(["bm-camp", "mv"])("fetches a %s identity in the requested year with no contact fields", async (type) => {
    mockGetBmRecord.mockResolvedValue({
      record: { uid: "uid", year: 2026, name: "Official", description: "Description", tags: ["solar"] },
      dataStatus: { state: "ok" },
    });
    const result = await fetchResource(`${type}:2026:uid`);
    expect(result).toMatchObject({
      id: `${type}:2026:uid`,
      title: "Official",
      text: expect.stringContaining("Description"),
      metadata: { year: 2026, dataStatus: { state: "ok" } },
    });
    expect(mockGetBmRecord).toHaveBeenCalledWith(type === "mv" ? "mv" : "camp", "uid");
    mockGetBmRecord.mockResolvedValue({
      record: { uid: "uid", year: 2025, name: "Wrong year" },
      dataStatus: { state: "ok" },
    });
    await expect(fetchResource(`${type}:2026:uid`)).rejects.toThrow("Resource not found");
  });
  it("keeps good sources when the vehicle API fails", async () => {
    mockListVehicles.mockRejectedValue(new Error("unavailable"));
    mockListBmCamps.mockResolvedValue(page([{ uid: "official", name: "Official" }]));
    const result = await searchResources("camp");
    expect(result.results).toHaveLength(1);
    expect(result.dataStatus).toMatchObject({ mutantVehicles: { state: "unavailable" }, bmCamps: { state: "ok" } });
  });
  it("does not request vehicles or camps in an unsupported historical year", async () => {
    const result = await searchResources("archive", 2012);
    expect(mockListBmEvents).toHaveBeenCalledWith(expect.objectContaining({ year: 2012 }));
    expect(mockListVehicles).not.toHaveBeenCalled();
    expect(mockListBmCamps).not.toHaveBeenCalled();
    expect(mockListBmArt).not.toHaveBeenCalled();
    expect(result.dataStatus).toMatchObject({ mutantVehicles: { state: "unsupported_year" } });
  });
});
