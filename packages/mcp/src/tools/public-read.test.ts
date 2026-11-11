import { McpServer } from "@modelcontextprotocol/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ToolExtra } from "./account-auth";

const mockListListingsByOwner = vi.fn();
const mockGetResolvedPackingList = vi.fn();
const mockGetResolvedPackingItem = vi.fn();
const mockListPackingSources = vi.fn();
const mockListContainersWithCounts = vi.fn();
const mockListPackingByPlacement = vi.fn();
const mockToPackingItemCard = vi.fn((...args: unknown[]) => {
  const item = args[0] as { slug: string; name: string; category: string };
  const year = args[1] as number;
  return {
    kind: "packing_item",
    slug: item.slug,
    name: item.name,
    category: item.category,
    notes: null,
    status: null,
    year,
    layer: "global",
    actions: ["have", "need", "nope", "packed", "camp_has", "hide"],
  };
});

vi.mock("@playa-os/db", () => ({
  SHELTER_TYPES: ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"],
  COMMUNITY_PACKING_LIST: [
    {
      category: "Water",
      items: [
        { slug: "water-bottle", name: "Water Bottle" },
        { slug: "hydration-pack", name: "Hydration Pack" },
      ],
    },
    { category: "Shelter", items: [{ slug: "tent", name: "Tent" }] },
  ],
  currentBmYear: () => 2026,
  listListingsByOwner: (...a: unknown[]) => mockListListingsByOwner(...a),
  getResolvedPackingList: (...a: unknown[]) => mockGetResolvedPackingList(...a),
  getResolvedPackingItem: (...a: unknown[]) => mockGetResolvedPackingItem(...a),
  listPackingSources: (...a: unknown[]) => mockListPackingSources(...a),
  listContainersWithCounts: (...a: unknown[]) => mockListContainersWithCounts(...a),
  listPackingByPlacement: (...a: unknown[]) => mockListPackingByPlacement(...a),
  toPackingItemCard: (...a: unknown[]) => mockToPackingItemCard(...a),
}));

import { registerPublicReadTools } from "./public-read";

type ToolResult = {
  content: Array<{ text: string }>;
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
};

function makeServer(): McpServer {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerPublicReadTools(server);
  return server;
}

function callTool(
  server: McpServer,
  name: string,
  args: Record<string, unknown>,
  extra: ToolExtra,
): Promise<ToolResult> {
  const handlers = (
    server as unknown as {
      _registeredTools: Record<string, { handler: (args: unknown, extra: unknown) => Promise<ToolResult> }>;
    }
  )._registeredTools;
  return handlers[name].handler(args, extra);
}

function payload(r: ToolResult): unknown {
  return JSON.parse(r.content[0].text);
}

const USER = "11111111-1111-4111-8111-111111111111";
const AUTHED = {
  http: { authInfo: { scopes: ["public:write"], extra: { supabaseUserId: USER, email: "owner@example.com" } } },
};
/** A read-only token — reading your own data must still work. */
const READ_ONLY = { http: { authInfo: { scopes: ["public:read"], extra: { supabaseUserId: USER } } } };
const ANON = {};

const READ_TOOLS: Array<[string, Record<string, unknown>]> = [
  ["playaos_list_packing_sources", {}],
  ["playaos_list_containers", {}],
  ["playaos_list_packed_items", { filter: "unpacked" }],
  ["playaos_my_listings", {}],
  ["playaos_my_packing_list", {}],
  ["playaos_show_packing_item", { slug: "tent" }],
];

describe("registerPublicReadTools", () => {
  beforeEach(() => vi.clearAllMocks());

  it("my_listings errors (does not read) without an account", async () => {
    const r = await callTool(makeServer(), "playaos_my_listings", {}, ANON);
    expect(r.isError).toBe(true);
    expect(mockListListingsByOwner).not.toHaveBeenCalled();
  });

  it("my_listings returns the caller's own listings", async () => {
    mockListListingsByOwner.mockResolvedValue([{ id: "L1", title: "Free bike", status: "active" }]);
    const r = await callTool(makeServer(), "playaos_my_listings", {}, AUTHED);
    expect(mockListListingsByOwner).toHaveBeenCalledWith(USER);
    expect(r.isError).toBeFalsy();
    expect(payload(r)).toEqual({ listings: [{ id: "L1", title: "Free bike", status: "active" }] });
  });

  it.each(READ_TOOLS)("%s works on a read-only token (no write scope required)", async (tool, args) => {
    mockListListingsByOwner.mockResolvedValue([]);
    mockGetResolvedPackingList.mockResolvedValue([]);
    mockListContainersWithCounts.mockResolvedValue([]);
    mockListPackingByPlacement.mockResolvedValue([]);
    mockGetResolvedPackingItem.mockResolvedValue({
      slug: "tent",
      name: "Tent",
      category: "Shelter",
      notes: null,
      status: null,
      layer: "global",
    });
    mockListPackingSources.mockResolvedValue([]);
    const r = await callTool(makeServer(), tool, args, READ_ONLY);
    expect(r.isError).toBeFalsy();
  });

  it.each(READ_TOOLS)("%s errors without an account", async (tool) => {
    const r = await callTool(makeServer(), tool, {}, ANON);
    expect(r.isError).toBe(true);
    expect(mockListListingsByOwner).not.toHaveBeenCalled();
    expect(mockGetResolvedPackingList).not.toHaveBeenCalled();
    expect(mockListPackingSources).not.toHaveBeenCalled();
  });

  it("registers the authenticated public read tools", () => {
    const names = Object.keys(
      (makeServer() as unknown as { _registeredTools: Record<string, unknown> })._registeredTools,
    ).sort();
    expect(names).toEqual([
      "playaos_list_containers",
      "playaos_list_packed_items",
      "playaos_list_packing_sources",
      "playaos_my_listings",
      "playaos_my_packing_list",
      "playaos_show_packing_item",
    ]);
  });

  it("show_packing_item returns a single-item card with interactive widget meta", async () => {
    mockGetResolvedPackingItem.mockResolvedValue({
      slug: "water/bottle",
      name: "Bottle",
      category: "Water",
      notes: null,
      status: "need",
      layer: "global",
    });
    const r = await callTool(makeServer(), "playaos_show_packing_item", { slug: "water/bottle" }, AUTHED);
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toMatchObject({ kind: "packing_item", slug: "water/bottle" });
    expect(r._meta?.["openai/outputTemplate"]).toBe("ui://widget/playa-packing-item.html");
    expect(r._meta?.["openai/widgetAccessible"]).toBe(true);
  });

  it("my_packing_list is the composed view: base + camp + personal, defaults to the current year, passes shelter through", async () => {
    mockGetResolvedPackingList.mockResolvedValue([{ slug: "tent", category: "Shelter", name: "Tent" }]);
    const r = await callTool(makeServer(), "playaos_my_packing_list", { shelter: "rv" }, AUTHED);
    expect(mockGetResolvedPackingList).toHaveBeenCalledWith(
      // No camp: no assignment read, the explicit shelter still filters (playa-0i3qp.11.5.12).
      expect.objectContaining({ supabaseUserId: USER, orgId: null, shelterScope: { kind: "none" }, shelter: "rv" }),
    );
    expect(r.isError).toBeFalsy();
    expect(payload(r)).toMatchObject({ items: [{ slug: "tent", category: "Shelter", name: "Tent" }], total: 1 });
  });

  it("my_packing_list passes an explicit year through untouched", async () => {
    mockGetResolvedPackingList.mockResolvedValue([]);
    await callTool(makeServer(), "playaos_my_packing_list", { year: 2025 }, AUTHED);
    expect(mockGetResolvedPackingList).toHaveBeenCalledWith(expect.objectContaining({ year: 2025 }));
  });

  it("list_packing_sources returns the caller's join state, enriched with display info", async () => {
    mockListPackingSources.mockResolvedValue([{ source: "community", joined: true }]);
    const r = await callTool(makeServer(), "playaos_list_packing_sources", {}, AUTHED);
    expect(mockListPackingSources).toHaveBeenCalledWith(USER);
    expect(r.isError).toBeFalsy();
    const result = payload(r) as {
      sources: Array<{ source: string; joined: boolean; name: string; description: string }>;
    };
    expect(result.sources[0]).toMatchObject({
      source: "community",
      joined: true,
      name: "Community list",
    });
    expect(result.sources[0].description).toMatch(/^3 items from "Burning Man Packing List"/);
  });
});
