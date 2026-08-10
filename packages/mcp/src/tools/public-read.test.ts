import { McpServer } from "@modelcontextprotocol/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ToolExtra } from "./account-auth";

const mockListListingsByOwner = vi.fn();
const mockGetResolvedPackingList = vi.fn();
const mockListPackingSources = vi.fn();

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
  listPackingSources: (...a: unknown[]) => mockListPackingSources(...a),
}));

import { registerPublicReadTools } from "./public-read";

type ToolResult = { content: Array<{ text: string }>; isError?: boolean; structuredContent?: Record<string, unknown> };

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
  ["playaos_my_listings", {}],
  ["playaos_my_packing_list", {}],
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

  it.each(READ_TOOLS)("%s works on a read-only token (no write scope required)", async (tool) => {
    mockListListingsByOwner.mockResolvedValue([]);
    mockGetResolvedPackingList.mockResolvedValue([]);
    mockListPackingSources.mockResolvedValue([]);
    const r = await callTool(makeServer(), tool, {}, READ_ONLY);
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
    expect(names).toEqual(["playaos_list_packing_sources", "playaos_my_listings", "playaos_my_packing_list"]);
  });

  it("my_packing_list is the composed view: base + camp + personal, defaults to the current year, passes shelter through", async () => {
    mockGetResolvedPackingList.mockResolvedValue([{ slug: "tent", category: "Shelter", name: "Tent" }]);
    const r = await callTool(makeServer(), "playaos_my_packing_list", { shelter: "rv" }, AUTHED);
    expect(mockGetResolvedPackingList).toHaveBeenCalledWith(
      expect.objectContaining({ supabaseUserId: USER, orgId: null, shelter: "rv" }),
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
