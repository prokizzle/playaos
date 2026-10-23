import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { registerListMyBins } from "./list-my-bins";

function buildServer() {
  const tools = new Map<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }>();
  const server = {
    registerTool: vi.fn((name: string, _schema: unknown, handler: unknown) => {
      tools.set(name, { handler: handler as never });
    }),
  } as unknown as McpServer;
  return { server, tools };
}

const inSpy = vi.fn();
let binsResult: {
  data: Array<{ id: string; name: string; transport_type: string }> | null;
  error: { message: string } | null;
} = {
  data: [],
  error: null,
};
let binItemsResult: { data: Array<{ bin_id: string }> | null; error: { message: string } | null } = {
  data: [],
  error: null,
};

vi.mock("../auth", () => ({
  getAuthContext: () => ({
    user: { id: "u1", email: null },
    supabase: {
      from: (table: string) => {
        if (table === "pack_bins") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => Promise.resolve(binsResult),
                }),
              }),
            }),
          };
        }
        if (table === "pack_bin_items") {
          return {
            select: () => ({
              in: (col: string, ids: string[]) => {
                inSpy(col, ids);
                return Promise.resolve(binItemsResult);
              },
            }),
          };
        }
        return {};
      },
    },
  }),
}));
vi.mock("../year", () => ({ getDefaultCampYear: () => 2026 }));

function reset(): void {
  inSpy.mockClear();
  binsResult = { data: [], error: null };
  binItemsResult = { data: [], error: null };
}

describe("list_my_bins", () => {
  it("returns bins with per-bin item counts", async () => {
    reset();
    binsResult = {
      data: [
        { id: "b1", name: "Blue Bin", transport_type: "carrying" },
        { id: "b2", name: "Shipping Box", transport_type: "shipping" },
      ],
      error: null,
    };
    binItemsResult = {
      data: [{ bin_id: "b1" }, { bin_id: "b1" }, { bin_id: "b2" }],
      error: null,
    };
    const { server, tools } = buildServer();
    registerListMyBins(server);
    const result = (await tools
      .get("list_my_bins")!
      .handler({}, { authInfo: { token: "t", extra: { userId: "u1" } } })) as {
      structuredContent: { bins: Array<{ id: string; item_count: number; transport_type: string }> };
    };
    expect(result.structuredContent.bins).toEqual([
      { id: "b1", name: "Blue Bin", transport_type: "carrying", item_count: 2 },
      { id: "b2", name: "Shipping Box", transport_type: "shipping", item_count: 1 },
    ]);
    expect(inSpy).toHaveBeenCalledWith("bin_id", ["b1", "b2"]);
  });

  it("returns empty bins array and skips the items query when user has no bins", async () => {
    reset();
    binsResult = { data: [], error: null };
    const { server, tools } = buildServer();
    registerListMyBins(server);
    const result = (await tools
      .get("list_my_bins")!
      .handler({}, { authInfo: { token: "t", extra: { userId: "u1" } } })) as {
      structuredContent: { bins: unknown[] };
    };
    expect(result.structuredContent.bins).toEqual([]);
    expect(inSpy).not.toHaveBeenCalled();
  });

  it("sets item_count = 0 for bins with no assigned items", async () => {
    reset();
    binsResult = { data: [{ id: "b3", name: "Empty", transport_type: "container" }], error: null };
    binItemsResult = { data: [], error: null };
    const { server, tools } = buildServer();
    registerListMyBins(server);
    const result = (await tools
      .get("list_my_bins")!
      .handler({}, { authInfo: { token: "t", extra: { userId: "u1" } } })) as {
      structuredContent: { bins: Array<{ item_count: number }> };
    };
    expect(result.structuredContent.bins[0].item_count).toBe(0);
  });

  it("throws -32001 when authInfo missing", async () => {
    reset();
    const { server, tools } = buildServer();
    registerListMyBins(server);
    await expect(tools.get("list_my_bins")!.handler({}, { authInfo: undefined })).rejects.toMatchObject({
      code: -32001,
    });
  });
});
