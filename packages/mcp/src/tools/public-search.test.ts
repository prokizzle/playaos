import { beforeEach, describe, expect, it, vi } from "vitest";

const mockListBmEvents = vi.fn();
const mockListBmArt = vi.fn();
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
  currentBmYear: () => 2026,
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
  currentBmYear: () => 2026,
  listBmEvents: (...args: unknown[]) => mockListBmEvents(...args),
  listBmArt: (...args: unknown[]) => mockListBmArt(...args),
  getBmEventByUid: (...args: unknown[]) => mockGetBmEventByUid(...args),
  getBmArtByUid: (...args: unknown[]) => mockGetBmArtByUid(...args),
}));

import { fetchResource, searchResources } from "./public-search";

describe("searchResources", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListBmEvents.mockResolvedValue(page([]));
    mockListBmArt.mockResolvedValue(page([]));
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
