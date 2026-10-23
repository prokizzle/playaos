import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { registerWhatAmIMissing } from "./what-am-i-missing";

function buildServer() {
  const tools = new Map<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }>();
  const server = {
    registerTool: vi.fn((name: string, _schema: unknown, handler: unknown) => {
      tools.set(name, { handler: handler as never });
    }),
  } as unknown as McpServer;
  return { server, tools };
}

let mustsResult: {
  data: Array<{ id: string; name: string; priority: string; category_id: string }> | null;
  error: { message: string } | null;
} = {
  data: [],
  error: null,
};
let ownedResult: { data: Array<{ item_id: string }> | null; error: { message: string } | null } = {
  data: [],
  error: null,
};
const inSpy = vi.fn();

vi.mock("../auth", () => ({
  getAuthContext: () => ({
    user: { id: "u1", email: null },
    supabase: {
      from: (table: string) => {
        if (table === "packing_list_items") {
          return {
            select: () => ({
              eq: () => Promise.resolve(mustsResult),
            }),
          };
        }
        if (table === "member_packing_items") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  in: (col: string, vals: string[]) => {
                    inSpy(col, vals);
                    return Promise.resolve(ownedResult);
                  },
                }),
              }),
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
  mustsResult = { data: [], error: null };
  ownedResult = { data: [], error: null };
  inSpy.mockClear();
}

describe("what_am_i_missing", () => {
  it("returns must-priority items the user has not marked 'have'", async () => {
    reset();
    mustsResult = {
      data: [
        { id: "m1", name: "Tent", priority: "must", category_id: "c1" },
        { id: "m2", name: "Water", priority: "must", category_id: "c1" },
        { id: "m3", name: "Hat", priority: "must", category_id: "c2" },
      ],
      error: null,
    };
    ownedResult = { data: [{ item_id: "m1" }], error: null };
    const { server, tools } = buildServer();
    registerWhatAmIMissing(server);
    const result = (await tools
      .get("what_am_i_missing")!
      .handler({}, { authInfo: { token: "t", extra: { userId: "u1" } } })) as {
      structuredContent: { missing: Array<{ id: string }> };
    };
    expect(result.structuredContent.missing.map((m) => m.id)).toEqual(["m2", "m3"]);
  });

  it("returns empty missing when user has marked all musts as 'have'", async () => {
    reset();
    mustsResult = {
      data: [{ id: "m1", name: "Tent", priority: "must", category_id: "c1" }],
      error: null,
    };
    ownedResult = { data: [{ item_id: "m1" }], error: null };
    const { server, tools } = buildServer();
    registerWhatAmIMissing(server);
    const result = (await tools
      .get("what_am_i_missing")!
      .handler({}, { authInfo: { token: "t", extra: { userId: "u1" } } })) as {
      structuredContent: { missing: unknown[] };
    };
    expect(result.structuredContent.missing).toEqual([]);
  });

  it("returns all musts when user has none marked 'have'", async () => {
    reset();
    mustsResult = {
      data: [
        { id: "m1", name: "Tent", priority: "must", category_id: "c1" },
        { id: "m2", name: "Water", priority: "must", category_id: "c1" },
      ],
      error: null,
    };
    ownedResult = { data: [], error: null };
    const { server, tools } = buildServer();
    registerWhatAmIMissing(server);
    const result = (await tools
      .get("what_am_i_missing")!
      .handler({}, { authInfo: { token: "t", extra: { userId: "u1" } } })) as {
      structuredContent: { missing: Array<{ id: string }> };
    };
    expect(result.structuredContent.missing.map((m) => m.id)).toEqual(["m1", "m2"]);
  });

  it("filters by all satisfied statuses (have, packed, camp_has, nope) — not just have", async () => {
    reset();
    mustsResult = {
      data: [
        { id: "m1", name: "Tent", priority: "must", category_id: "c1" },
        { id: "m2", name: "Water", priority: "must", category_id: "c1" },
        { id: "m3", name: "Hat", priority: "must", category_id: "c2" },
        { id: "m4", name: "Sunblock", priority: "must", category_id: "c2" },
        { id: "m5", name: "Goggles", priority: "must", category_id: "c2" },
      ],
      error: null,
    };
    // Mock returns one row per status — these are the DB-filtered results after .in().
    // m1 = have, m2 = packed, m3 = camp_has, m4 = nope; m5 has no member row (= need).
    ownedResult = {
      data: [{ item_id: "m1" }, { item_id: "m2" }, { item_id: "m3" }, { item_id: "m4" }],
      error: null,
    };
    const { server, tools } = buildServer();
    registerWhatAmIMissing(server);
    const result = (await tools
      .get("what_am_i_missing")!
      .handler({}, { authInfo: { token: "t", extra: { userId: "u1" } } })) as {
      structuredContent: { missing: Array<{ id: string }> };
    };
    // Only m5 should be missing; m1-m4 are covered by one of the satisfied statuses.
    expect(result.structuredContent.missing.map((m) => m.id)).toEqual(["m5"]);
    // Verify the tool passes all four statuses to the DB filter.
    expect(inSpy).toHaveBeenCalledWith("status", ["have", "packed", "camp_has", "nope"]);
  });

  it("throws -32001 when authInfo missing", async () => {
    reset();
    const { server, tools } = buildServer();
    registerWhatAmIMissing(server);
    await expect(tools.get("what_am_i_missing")!.handler({}, { authInfo: undefined })).rejects.toMatchObject({
      code: -32001,
    });
  });
});
