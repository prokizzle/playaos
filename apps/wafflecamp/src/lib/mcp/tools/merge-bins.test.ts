import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { registerMergeBins } from "./merge-bins";

function buildServer() {
  const tools = new Map<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }>();
  const server = {
    registerTool: vi.fn((name: string, _schema: unknown, handler: unknown) => {
      tools.set(name, { handler: handler as never });
    }),
  } as unknown as McpServer;
  return { server, tools };
}

interface BinItemRow {
  id: string;
  bin_id: string;
  item_id: string | null;
  custom_item_id: string | null;
}

const SRC_UUID = "00000000-0000-0000-0000-00000000csrc";
const TGT_UUID = "00000000-0000-0000-0000-00000000ctgt";

const deleteByIdsSpy = vi.fn();
const updateBinIdSpy = vi.fn();
const deleteBinSpy = vi.fn();
const state: {
  bins: Array<{ id: string; name: string }>;
  binItems: BinItemRow[];
} = { bins: [], binItems: [] };

vi.mock("../auth", () => ({
  getAuthContext: () => ({
    user: { id: "u1", email: null },
    supabase: {
      from: (table: string) => {
        if (table === "pack_bins") {
          return {
            select: () => ({
              in: () => ({
                eq: () => ({
                  eq: () => Promise.resolve({ data: state.bins, error: null }),
                }),
              }),
            }),
            delete: () => ({
              eq: (_col: string, val: unknown) => {
                deleteBinSpy(val);
                return { eq: () => Promise.resolve({ error: null }) };
              },
            }),
          };
        }
        if (table === "pack_bin_items") {
          return {
            select: () => ({
              in: () => Promise.resolve({ data: state.binItems, error: null }),
            }),
            delete: () => ({
              in: (_col: string, ids: string[]) => {
                deleteByIdsSpy(ids);
                return Promise.resolve({ error: null });
              },
            }),
            update: (payload: unknown) => {
              updateBinIdSpy(payload);
              return {
                eq: () => Promise.resolve({ error: null }),
              };
            },
          };
        }
        throw new Error(`merge-bins.test.ts: unmocked table "${table}"`);
      },
    },
  }),
}));
vi.mock("../year", () => ({ getDefaultCampYear: () => 2026 }));

function reset() {
  deleteByIdsSpy.mockClear();
  updateBinIdSpy.mockClear();
  deleteBinSpy.mockClear();
  state.bins = [];
  state.binItems = [];
}

describe("merge_bins", () => {
  it("moves all source items into target when no conflicts", async () => {
    reset();
    state.bins = [
      { id: SRC_UUID, name: "Source" },
      { id: TGT_UUID, name: "Target" },
    ];
    state.binItems = [
      { id: "x1", bin_id: SRC_UUID, item_id: "i1", custom_item_id: null },
      { id: "x2", bin_id: SRC_UUID, item_id: "i2", custom_item_id: null },
      { id: "x3", bin_id: SRC_UUID, item_id: null, custom_item_id: "c1" },
    ];
    const { server, tools } = buildServer();
    registerMergeBins(server);
    const result = (await tools.get("merge_bins")!.handler(
      {
        source_bin_id: "00000000-0000-0000-0000-00000000csrc",
        target_bin_id: "00000000-0000-0000-0000-00000000ctgt",
      },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as { structuredContent: { moved_count: number; deduped_count: number; merged: boolean } };
    expect(result.structuredContent).toMatchObject({ merged: true, moved_count: 3, deduped_count: 0 });
    expect(deleteByIdsSpy).not.toHaveBeenCalled();
    expect(updateBinIdSpy).toHaveBeenCalledWith(
      expect.objectContaining({ bin_id: "00000000-0000-0000-0000-00000000ctgt" }),
    );
    expect(deleteBinSpy).toHaveBeenCalledWith("00000000-0000-0000-0000-00000000csrc");
  });

  it("deduplicates conflicts before merging (target wins)", async () => {
    reset();
    state.bins = [
      { id: SRC_UUID, name: "Source" },
      { id: TGT_UUID, name: "Target" },
    ];
    state.binItems = [
      { id: "s1", bin_id: SRC_UUID, item_id: "i1", custom_item_id: null }, // conflicts with t1
      { id: "s2", bin_id: SRC_UUID, item_id: "i2", custom_item_id: null }, // moves
      { id: "t1", bin_id: TGT_UUID, item_id: "i1", custom_item_id: null }, // target's existing
    ];
    const { server, tools } = buildServer();
    registerMergeBins(server);
    const result = (await tools.get("merge_bins")!.handler(
      {
        source_bin_id: "00000000-0000-0000-0000-00000000csrc",
        target_bin_id: "00000000-0000-0000-0000-00000000ctgt",
      },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as { structuredContent: { moved_count: number; deduped_count: number } };
    expect(result.structuredContent.deduped_count).toBe(1);
    expect(result.structuredContent.moved_count).toBe(1);
    expect(deleteByIdsSpy).toHaveBeenCalledWith(["s1"]);
  });

  it("dedupes custom items too (target wins by custom_item_id)", async () => {
    reset();
    state.bins = [
      { id: SRC_UUID, name: "Source" },
      { id: TGT_UUID, name: "Target" },
    ];
    state.binItems = [
      { id: "sc1", bin_id: SRC_UUID, item_id: null, custom_item_id: "cust1" }, // conflicts
      { id: "tc1", bin_id: TGT_UUID, item_id: null, custom_item_id: "cust1" }, // target's
    ];
    const { server, tools } = buildServer();
    registerMergeBins(server);
    const result = (await tools.get("merge_bins")!.handler(
      {
        source_bin_id: "00000000-0000-0000-0000-00000000csrc",
        target_bin_id: "00000000-0000-0000-0000-00000000ctgt",
      },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as { structuredContent: { moved_count: number; deduped_count: number } };
    expect(result.structuredContent.deduped_count).toBe(1);
    expect(result.structuredContent.moved_count).toBe(0);
    expect(deleteByIdsSpy).toHaveBeenCalledWith(["sc1"]);
  });

  it("rejects when source_bin_id == target_bin_id", async () => {
    reset();
    const { server, tools } = buildServer();
    registerMergeBins(server);
    await expect(
      tools.get("merge_bins")!.handler(
        {
          source_bin_id: "00000000-0000-0000-0000-00000000csrc",
          target_bin_id: "00000000-0000-0000-0000-00000000csrc",
        },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      ),
    ).rejects.toMatchObject({ code: -32602 });
  });

  it("rejects when one of the bins is missing", async () => {
    reset();
    state.bins = [{ id: "src", name: "Source" }]; // target missing
    const { server, tools } = buildServer();
    registerMergeBins(server);
    await expect(
      tools.get("merge_bins")!.handler(
        {
          source_bin_id: "00000000-0000-0000-0000-00000000csrc",
          target_bin_id: "00000000-0000-0000-0000-00000000ctgt",
        },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      ),
    ).rejects.toMatchObject({ code: -32602 });
  });

  it("throws -32001 when authInfo missing", async () => {
    reset();
    const { server, tools } = buildServer();
    registerMergeBins(server);
    await expect(
      tools.get("merge_bins")!.handler(
        {
          source_bin_id: "00000000-0000-0000-0000-00000000csrc",
          target_bin_id: "00000000-0000-0000-0000-00000000ctgt",
        },
        { authInfo: undefined },
      ),
    ).rejects.toMatchObject({ code: -32001 });
  });
});
