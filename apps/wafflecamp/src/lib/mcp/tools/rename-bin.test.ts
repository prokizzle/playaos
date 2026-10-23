import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { registerRenameBin } from "./rename-bin";

function buildServer() {
  const tools = new Map<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }>();
  const server = {
    registerTool: vi.fn((name: string, _schema: unknown, handler: unknown) => {
      tools.set(name, { handler: handler as never });
    }),
  } as unknown as McpServer;
  return { server, tools };
}

const updateSpy = vi.fn();
const state: {
  result: {
    data: { id: string; name: string; transport_type: string } | null;
    error: { message: string } | null;
  };
} = {
  result: { data: { id: "b1", name: "Renamed", transport_type: "carrying" }, error: null },
};

vi.mock("../auth", () => ({
  getAuthContext: () => ({
    user: { id: "u1", email: null },
    supabase: {
      from: () => ({
        update: (payload: unknown) => {
          updateSpy(payload);
          return {
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  select: () => ({
                    maybeSingle: () => Promise.resolve(state.result),
                  }),
                }),
              }),
            }),
          };
        },
      }),
    },
  }),
}));
vi.mock("../year", () => ({ getDefaultCampYear: () => 2026 }));

function reset() {
  updateSpy.mockClear();
  state.result = { data: { id: "b1", name: "Renamed", transport_type: "carrying" }, error: null };
}

describe("rename_bin", () => {
  it("renames a bin", async () => {
    reset();
    const { server, tools } = buildServer();
    registerRenameBin(server);
    const result = (await tools
      .get("rename_bin")!
      .handler(
        { bin_id: "00000000-0000-0000-0000-0000000000b1", name: "Renamed" },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      )) as { structuredContent: { id: string; name: string; transport_type: string } };
    expect(result.structuredContent).toEqual({ id: "b1", name: "Renamed", transport_type: "carrying" });
    expect(updateSpy).toHaveBeenCalledWith(expect.objectContaining({ name: "Renamed" }));
  });

  it("trims whitespace from name", async () => {
    reset();
    const { server, tools } = buildServer();
    registerRenameBin(server);
    await tools
      .get("rename_bin")!
      .handler(
        { bin_id: "00000000-0000-0000-0000-0000000000b1", name: "  Padded  " },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      );
    expect(updateSpy).toHaveBeenCalledWith(expect.objectContaining({ name: "Padded" }));
  });

  it("rejects blank/whitespace-only name", async () => {
    reset();
    const { server, tools } = buildServer();
    registerRenameBin(server);
    await expect(
      tools
        .get("rename_bin")!
        .handler(
          { bin_id: "00000000-0000-0000-0000-0000000000b1", name: "   " },
          { authInfo: { token: "t", extra: { userId: "u1" } } },
        ),
    ).rejects.toMatchObject({ code: -32602 });
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("throws -32602 when bin not found (zero rows updated)", async () => {
    reset();
    state.result = { data: null, error: null };
    const { server, tools } = buildServer();
    registerRenameBin(server);
    await expect(
      tools
        .get("rename_bin")!
        .handler(
          { bin_id: "00000000-0000-0000-0000-0000000000b9", name: "Anything" },
          { authInfo: { token: "t", extra: { userId: "u1" } } },
        ),
    ).rejects.toMatchObject({ code: -32602 });
  });

  it("throws -32001 when authInfo missing", async () => {
    reset();
    const { server, tools } = buildServer();
    registerRenameBin(server);
    await expect(
      tools
        .get("rename_bin")!
        .handler({ bin_id: "00000000-0000-0000-0000-0000000000b1", name: "X" }, { authInfo: undefined }),
    ).rejects.toMatchObject({ code: -32001 });
  });
});
