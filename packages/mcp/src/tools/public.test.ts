import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFetchEvents = vi.fn();
const mockFetchArt = vi.fn();
const mockListCamps = vi.fn();
const mockListListings = vi.fn();

vi.mock("@playa-os/shared/playa", () => ({
  fetchPlayaEvents: () => mockFetchEvents(),
  fetchPlayaArt: () => mockFetchArt(),
}));

const mockGetListingById = vi.fn();
const mockGetCampBySlug = vi.fn();

vi.mock("@playa-os/db", () => ({
  DEFAULT_PACKING_LIST: [{ name: "Shelter", items: [{ name: "Tent", notes: null }] }],
  listPublicCamps: (...args: unknown[]) => mockListCamps(...args),
  listPublicListings: (...args: unknown[]) => mockListListings(...args),
  getPublicListingById: (...args: unknown[]) => mockGetListingById(...args),
  getPublicCampBySlug: (...args: unknown[]) => mockGetCampBySlug(...args),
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
      "playaos_list_camp_directory",
      "playaos_list_events",
      "playaos_search_listings",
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
    mockFetchEvents.mockResolvedValue([
      { uid: "e1", title: "Yoga", url: "https://bm/e1", year: 2026, occurrence_set: [] },
    ]);
    mockFetchArt.mockResolvedValue([]);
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
    mockFetchEvents.mockResolvedValue([]);
    const result = await callTool(server, "fetch", { id: "event:nope" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/not found/i);
  });

  it("playaos_list_events returns events + total and filters by query", async () => {
    mockFetchEvents.mockResolvedValue([
      { uid: "e1", title: "Sunrise Yoga", description: null, hosted_by_camp: "Zen", year: 2026, occurrence_set: [] },
      { uid: "e2", title: "Bass Drop", description: null, hosted_by_camp: "Sound", year: 2026, occurrence_set: [] },
    ]);

    const all = parse(await callTool(server, "playaos_list_events"));
    expect((all.events as unknown[]).length).toBe(2);
    expect(all.total).toBe(2);

    const yoga = parse(await callTool(server, "playaos_list_events", { query: "yoga" }));
    expect((yoga.events as Array<{ uid: string }>).map((e) => e.uid)).toEqual(["e1"]);
  });

  it("caps event results at 50 but reports the true total", async () => {
    mockFetchEvents.mockResolvedValue(
      Array.from({ length: 120 }, (_, i) => ({ uid: `e${i}`, title: `Event ${i}`, year: 2026, occurrence_set: [] })),
    );
    const r = parse(await callTool(server, "playaos_list_events"));
    expect((r.events as unknown[]).length).toBe(50);
    expect(r.total).toBe(120);
  });

  it("every public tool drives a ChatGPT widget (resource + outputTemplate meta + structuredContent)", async () => {
    mockFetchEvents.mockResolvedValue([]);
    mockFetchArt.mockResolvedValue([]);
    mockListCamps.mockResolvedValue([]);
    mockListListings.mockResolvedValue([]);

    const resources = (server as unknown as { _registeredResources: Record<string, unknown> })._registeredResources;
    const widgets: Array<[string, string]> = [
      ["playaos_list_events", "ui://widget/playa-events.html"],
      ["playaos_list_art", "ui://widget/playa-art.html"],
      ["playaos_get_packing_template", "ui://widget/playa-packing.html"],
      ["playaos_list_camp_directory", "ui://widget/playa-directory.html"],
      ["playaos_search_listings", "ui://widget/playa-listings.html"],
    ];

    for (const [tool, uri] of widgets) {
      expect(resources[uri]).toBeDefined();
      const result = await callTool(server, tool);
      expect(result._meta?.["openai/outputTemplate"]).toBe(uri);
      expect(result.structuredContent).toBeDefined();
    }
  });

  it("playaos_list_art filters by query", async () => {
    mockFetchArt.mockResolvedValue([
      { uid: "a1", name: "Temple", artist: "X", description: null, year: 2026 },
      { uid: "a2", name: "Lotus", artist: "Y", description: null, year: 2026 },
    ]);
    const r = parse(await callTool(server, "playaos_list_art", { query: "lotus" }));
    expect((r.art as Array<{ uid: string }>).map((a) => a.uid)).toEqual(["a2"]);
  });

  it("playaos_get_packing_template returns the canonical categories", async () => {
    const r = parse(await callTool(server, "playaos_get_packing_template"));
    expect((r.categories as Array<{ name: string }>)[0].name).toBe("Shelter");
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
});
