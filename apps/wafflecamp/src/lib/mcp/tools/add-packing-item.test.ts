import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { registerAddPackingItem } from "./add-packing-item";

function buildServer() {
  const tools = new Map<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }>();
  const server = {
    registerTool: vi.fn((name: string, _schema: unknown, handler: unknown) => {
      tools.set(name, { handler: handler as never });
    }),
  } as unknown as McpServer;
  return { server, tools };
}

const insertSpy = vi.fn();
let insertResult: { data: unknown; error: { message: string } | null } = { data: null, error: null };
let categoryResult: { data: { id: string } | null; error: { message: string } | null } = {
  data: { id: "cat-other" },
  error: null,
};

vi.mock("../auth", () => ({
  getAuthContext: () => ({
    user: { id: "u1", email: null },
    supabase: {
      from: (table: string) => {
        if (table === "packing_list_categories") {
          return {
            select: () => ({
              eq: () => ({
                single: () => Promise.resolve(categoryResult),
              }),
            }),
          };
        }
        if (table === "member_custom_packing_items") {
          return {
            insert: (payload: unknown) => {
              insertSpy(payload);
              return {
                select: () => ({
                  single: () => Promise.resolve(insertResult),
                }),
              };
            },
          };
        }
        return {};
      },
    },
  }),
}));
vi.mock("../year", () => ({ getDefaultCampYear: () => 2026 }));

function resetMocks(): void {
  insertSpy.mockClear();
  insertResult = {
    data: { id: "new-1", name: "Bug spray", priority: "nice", status: "need" },
    error: null,
  };
  categoryResult = { data: { id: "cat-other" }, error: null };
}

describe("add_packing_item", () => {
  it("inserts a custom item with the provided category_id", async () => {
    resetMocks();
    const { server, tools } = buildServer();
    registerAddPackingItem(server);
    const result = (await tools
      .get("add_packing_item")!
      .handler(
        { name: "Bug spray", priority: "nice", category_id: "11111111-1111-1111-1111-111111111111" },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      )) as { structuredContent: { id: string; status: string } };

    expect(result.structuredContent).toMatchObject({ id: "new-1", status: "need" });
    expect(insertSpy).toHaveBeenCalledWith({
      user_id: "u1",
      name: "Bug spray",
      priority: "nice",
      status: "need",
      year: 2026,
      category_id: "11111111-1111-1111-1111-111111111111",
    });
  });

  it("falls back to the 'Other' category when category_id omitted", async () => {
    resetMocks();
    const { server, tools } = buildServer();
    registerAddPackingItem(server);
    await tools
      .get("add_packing_item")!
      .handler({ name: "Bug spray", priority: "nice" }, { authInfo: { token: "t", extra: { userId: "u1" } } });
    expect(insertSpy).toHaveBeenCalledWith(expect.objectContaining({ category_id: "cat-other" }));
  });

  it("rejects an empty name", async () => {
    resetMocks();
    const { server, tools } = buildServer();
    registerAddPackingItem(server);
    await expect(
      tools
        .get("add_packing_item")!
        .handler({ name: "   ", priority: "nice" }, { authInfo: { token: "t", extra: { userId: "u1" } } }),
    ).rejects.toThrow();
  });

  it("throws -32001 when authInfo missing", async () => {
    resetMocks();
    const { server, tools } = buildServer();
    registerAddPackingItem(server);
    await expect(
      tools.get("add_packing_item")!.handler({ name: "Bug spray" }, { authInfo: undefined }),
    ).rejects.toMatchObject({ code: -32001 });
  });
});
