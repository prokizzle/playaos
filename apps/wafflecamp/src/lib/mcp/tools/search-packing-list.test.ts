import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { registerSearchPackingList } from "./search-packing-list";

function buildServer() {
  const tools = new Map<string, { schema: unknown; handler: (args: unknown, extra: unknown) => Promise<unknown> }>();
  const server = {
    registerTool: vi.fn((name: string, schema: unknown, handler: unknown) => {
      tools.set(name, { schema, handler: handler as never });
    }),
  } as unknown as McpServer;
  return { server, tools };
}

const fromSpy = vi.fn();
const selectSpy = vi.fn();
const ilikeSpy = vi.fn();
const limitSpy = vi.fn();
let nextResult: { data: unknown; error: { message: string } | null } = { data: [], error: null };

vi.mock("../auth", () => ({
  createAnonSupabaseClient: () => ({
    from: (table: string) => {
      fromSpy(table);
      return {
        select: (cols: string) => {
          selectSpy(cols);
          return {
            ilike: (col: string, pattern: string) => {
              ilikeSpy(col, pattern);
              return {
                limit: (n: number) => {
                  limitSpy(n);
                  return Promise.resolve(nextResult);
                },
              };
            },
          };
        },
      };
    },
  }),
}));

describe("search_packing_list", () => {
  beforeEach(() => {
    // Spies are module-scoped — reset between tests so call counts and arg
    // history don't leak across cases.
    fromSpy.mockClear();
    selectSpy.mockClear();
    ilikeSpy.mockClear();
    limitSpy.mockClear();
    nextResult = { data: [], error: null };
  });

  it("registers under expected name", () => {
    const { server, tools } = buildServer();
    registerSearchPackingList(server);
    expect(tools.has("search_packing_list")).toBe(true);
  });

  it("queries packing_list_items with limit and escaped ILIKE pattern", async () => {
    nextResult = {
      data: [{ id: "i1", name: "Sunscreen", category_id: "c1", priority: "must" }],
      error: null,
    };
    const { server, tools } = buildServer();
    registerSearchPackingList(server);
    const tool = tools.get("search_packing_list")!;

    const result = (await tool.handler({ query: "sun" }, { authInfo: undefined })) as {
      structuredContent: { items: Array<{ id: string }> };
    };

    expect(fromSpy).toHaveBeenCalledWith("packing_list_items");
    expect(selectSpy).toHaveBeenCalledWith("id, name, category_id, priority");
    expect(ilikeSpy).toHaveBeenCalledWith("name", "%sun%");
    expect(limitSpy).toHaveBeenCalledWith(25);
    expect(result.structuredContent.items).toEqual([
      { id: "i1", name: "Sunscreen", category_id: "c1", priority: "must" },
    ]);
  });

  it("escapes LIKE wildcards in user input", async () => {
    nextResult = { data: [], error: null };
    const { server, tools } = buildServer();
    registerSearchPackingList(server);
    const tool = tools.get("search_packing_list")!;
    await tool.handler({ query: "100% _good\\stuff" }, { authInfo: undefined });
    expect(ilikeSpy).toHaveBeenCalledWith("name", "%100\\% \\_good\\\\stuff%");
  });

  it("returns empty items when supabase returns no rows", async () => {
    nextResult = { data: null, error: null };
    const { server, tools } = buildServer();
    registerSearchPackingList(server);
    const tool = tools.get("search_packing_list")!;
    const result = (await tool.handler({ query: "x" }, { authInfo: undefined })) as {
      structuredContent: { items: unknown[] };
    };
    expect(result.structuredContent.items).toEqual([]);
  });

  it("throws when supabase returns an error", async () => {
    nextResult = { data: null, error: { message: "boom" } };
    const { server, tools } = buildServer();
    registerSearchPackingList(server);
    const tool = tools.get("search_packing_list")!;
    await expect(tool.handler({ query: "x" }, { authInfo: undefined })).rejects.toThrow();
  });
});
