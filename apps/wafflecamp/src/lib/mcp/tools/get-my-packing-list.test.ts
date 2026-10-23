import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { registerGetMyPackingList } from "./get-my-packing-list";

function buildServer() {
  const tools = new Map<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }>();
  const server = {
    registerTool: vi.fn((name: string, _schema: unknown, handler: unknown) => {
      tools.set(name, { handler: handler as never });
    }),
  } as unknown as McpServer;
  return { server, tools };
}

interface FixtureRows {
  defaults: Array<{ id: string; name: string; priority: string | null }>;
  memberStatuses: Array<{ item_id: string; status: string }>;
  customs: Array<{ id: string; name: string; priority: string | null; status: string }>;
  bins: Array<{ id: string; name: string }>;
  binItems: Array<{ bin_id: string; item_id: string | null; custom_item_id: string | null }>;
}

let rows: FixtureRows;
const inSpy = vi.fn();

vi.mock("../auth", () => ({
  getAuthContext: () => ({
    user: { id: "u1", email: null },
    supabase: {
      from: (table: string) => {
        if (table === "pack_bins") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => Promise.resolve({ data: rows.bins, error: null }),
              }),
            }),
          };
        }
        if (table === "packing_list_items") {
          return {
            select: () => ({
              order: () => Promise.resolve({ data: rows.defaults, error: null }),
            }),
          };
        }
        if (table === "member_packing_items") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => Promise.resolve({ data: rows.memberStatuses, error: null }),
              }),
            }),
          };
        }
        if (table === "member_custom_packing_items") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => Promise.resolve({ data: rows.customs, error: null }),
              }),
            }),
          };
        }
        if (table === "pack_bin_items") {
          return {
            select: () => ({
              in: (col: string, ids: string[]) => {
                inSpy(col, ids);
                return Promise.resolve({ data: rows.binItems, error: null });
              },
            }),
          };
        }
        return { select: () => Promise.resolve({ data: [], error: null }) };
      },
    },
  }),
}));
vi.mock("../year", () => ({ getDefaultCampYear: () => 2026 }));

function resetRows(): void {
  rows = { defaults: [], memberStatuses: [], customs: [], bins: [], binItems: [] };
  inSpy.mockClear();
}

describe("get_my_packing_list", () => {
  it("returns default item with member status override", async () => {
    resetRows();
    rows.defaults = [{ id: "d1", name: "Tent", priority: "must" }];
    rows.memberStatuses = [{ item_id: "d1", status: "have" }];
    const { server, tools } = buildServer();
    registerGetMyPackingList(server);
    const result = (await tools
      .get("get_my_packing_list")!
      .handler({}, { authInfo: { token: "t", extra: { userId: "u1" } } })) as {
      structuredContent: {
        year: number;
        items: Array<{
          id: string;
          status: string;
          is_custom: boolean;
          bin_id: string | null;
          bin_name: string | null;
        }>;
      };
    };
    expect(result.structuredContent.year).toBe(2026);
    expect(result.structuredContent.items).toEqual([
      { id: "d1", name: "Tent", priority: "must", status: "have", is_custom: false, bin_id: null, bin_name: null },
    ]);
  });

  it("falls back to 'review' for default item with no member status row", async () => {
    resetRows();
    rows.defaults = [{ id: "d2", name: "Goggles", priority: null }];
    const { server, tools } = buildServer();
    registerGetMyPackingList(server);
    const result = (await tools
      .get("get_my_packing_list")!
      .handler({}, { authInfo: { token: "t", extra: { userId: "u1" } } })) as {
      structuredContent: { items: Array<{ id: string; status: string; is_custom: boolean }> };
    };
    expect(result.structuredContent.items[0]).toEqual({
      id: "d2",
      name: "Goggles",
      priority: null,
      status: "review",
      is_custom: false,
      bin_id: null,
      bin_name: null,
    });
  });

  it("includes custom items with their own status and is_custom=true", async () => {
    resetRows();
    rows.customs = [{ id: "c1", name: "Bug spray", priority: "nice", status: "need" }];
    const { server, tools } = buildServer();
    registerGetMyPackingList(server);
    const result = (await tools
      .get("get_my_packing_list")!
      .handler({}, { authInfo: { token: "t", extra: { userId: "u1" } } })) as {
      structuredContent: { items: Array<{ id: string; status: string; is_custom: boolean }> };
    };
    expect(result.structuredContent.items).toEqual([
      { id: "c1", name: "Bug spray", priority: "nice", status: "need", is_custom: true, bin_id: null, bin_name: null },
    ]);
  });

  it("resolves bin_name for items assigned to a bin", async () => {
    resetRows();
    rows.defaults = [{ id: "d3", name: "Hat", priority: "nice" }];
    rows.bins = [{ id: "b1", name: "Blue Suitcase" }];
    rows.binItems = [{ bin_id: "b1", item_id: "d3", custom_item_id: null }];
    const { server, tools } = buildServer();
    registerGetMyPackingList(server);
    const result = (await tools
      .get("get_my_packing_list")!
      .handler({}, { authInfo: { token: "t", extra: { userId: "u1" } } })) as {
      structuredContent: { items: Array<{ id: string; bin_id: string | null; bin_name: string | null }> };
    };
    expect(result.structuredContent.items[0]).toEqual(
      expect.objectContaining({ id: "d3", bin_id: "b1", bin_name: "Blue Suitcase" }),
    );
    expect(inSpy).toHaveBeenCalledWith("bin_id", ["b1"]);
  });

  it("skips the bin-items query when user has no bins", async () => {
    resetRows();
    rows.defaults = [{ id: "d4", name: "Sleeping bag", priority: "must" }];
    rows.bins = [];
    const { server, tools } = buildServer();
    registerGetMyPackingList(server);
    await tools.get("get_my_packing_list")!.handler({}, { authInfo: { token: "t", extra: { userId: "u1" } } });
    expect(inSpy).not.toHaveBeenCalled();
  });

  it("throws -32001 when authInfo missing", async () => {
    resetRows();
    const { server, tools } = buildServer();
    registerGetMyPackingList(server);
    await expect(tools.get("get_my_packing_list")!.handler({}, { authInfo: undefined })).rejects.toMatchObject({
      code: -32001,
    });
  });
});
