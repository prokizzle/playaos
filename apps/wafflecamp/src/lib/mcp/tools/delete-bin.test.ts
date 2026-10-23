import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { registerDeleteBin } from "./delete-bin";

function buildServer() {
  const tools = new Map<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }>();
  const server = {
    registerTool: vi.fn((name: string, _schema: unknown, handler: unknown) => {
      tools.set(name, { handler: handler as never });
    }),
  } as unknown as McpServer;
  return { server, tools };
}

const deleteSpy = vi.fn();
const state: {
  selectResult: { data: { id: string; name: string } | null; error: { message: string } | null };
  deleteResult: { error: { message: string } | null };
} = {
  selectResult: { data: { id: "b1", name: "Blue" }, error: null },
  deleteResult: { error: null },
};

vi.mock("../auth", () => ({
  getAuthContext: () => ({
    user: { id: "u1", email: null },
    supabase: {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () => Promise.resolve(state.selectResult),
              }),
            }),
          }),
        }),
        delete: () => ({
          eq: (col: string, val: unknown) => {
            deleteSpy(col, val);
            return { eq: () => Promise.resolve(state.deleteResult) };
          },
        }),
      }),
    },
  }),
}));
vi.mock("../year", () => ({ getDefaultCampYear: () => 2026 }));

function reset() {
  deleteSpy.mockClear();
  state.selectResult = { data: { id: "b1", name: "Blue" }, error: null };
  state.deleteResult = { error: null };
}

describe("delete_bin", () => {
  it("deletes a bin owned by the user", async () => {
    reset();
    const { server, tools } = buildServer();
    registerDeleteBin(server);
    const result = (await tools
      .get("delete_bin")!
      .handler(
        { bin_id: "00000000-0000-0000-0000-0000000000b1" },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      )) as { structuredContent: { deleted: boolean; bin_id: string; name: string } };
    expect(result.structuredContent).toEqual({
      deleted: true,
      bin_id: "00000000-0000-0000-0000-0000000000b1",
      name: "Blue",
    });
    expect(deleteSpy).toHaveBeenCalledWith("id", "00000000-0000-0000-0000-0000000000b1");
  });

  it("throws -32602 when bin not found", async () => {
    reset();
    state.selectResult = { data: null, error: null };
    const { server, tools } = buildServer();
    registerDeleteBin(server);
    await expect(
      tools
        .get("delete_bin")!
        .handler(
          { bin_id: "00000000-0000-0000-0000-0000000000b9" },
          { authInfo: { token: "t", extra: { userId: "u1" } } },
        ),
    ).rejects.toMatchObject({ code: -32602 });
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it("throws -32001 when authInfo missing", async () => {
    reset();
    const { server, tools } = buildServer();
    registerDeleteBin(server);
    await expect(
      tools.get("delete_bin")!.handler({ bin_id: "00000000-0000-0000-0000-0000000000b1" }, { authInfo: undefined }),
    ).rejects.toMatchObject({ code: -32001 });
  });
});
