import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { registerCreateBin } from "./create-bin";

function buildServer() {
  const tools = new Map<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }>();
  const server = {
    registerTool: vi.fn((name: string, _schema: unknown, handler: unknown) => {
      tools.set(name, { handler: handler as never });
    }),
  } as unknown as McpServer;
  return { server, tools };
}

const sortOrderSpy = vi.fn();
const insertSpy = vi.fn();
let sortOrderResult: { data: Array<{ sort_order: number }> | null; error: { message: string } | null } = {
  data: [],
  error: null,
};
type InsertCallResult = {
  data: { id: string; name: string; transport_type: string } | null;
  error: { message: string; code?: string } | null;
};
let insertResult: InsertCallResult = {
  data: { id: "bin-new", name: "Blue Bin", transport_type: "carrying" },
  error: null,
};
// When set, each insert pops the next result from this queue (used to simulate
// 23505 retries). When empty, falls back to `insertResult`.
const insertResultQueue: InsertCallResult[] = [];

vi.mock("../auth", () => ({
  getAuthContext: () => ({
    user: { id: "u1", email: null },
    supabase: {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              order: () => ({
                limit: (n: number) => {
                  sortOrderSpy(n);
                  return Promise.resolve(sortOrderResult);
                },
              }),
            }),
          }),
        }),
        insert: (payload: unknown) => {
          insertSpy(payload);
          return {
            select: () => ({
              single: () => {
                // If a queue of results is set up (insertResultQueue), pop the next
                // one to simulate retry behavior. Otherwise return the static result.
                if (insertResultQueue.length > 0) {
                  return Promise.resolve(insertResultQueue.shift()!);
                }
                return Promise.resolve(insertResult);
              },
            }),
          };
        },
      }),
    },
  }),
}));
vi.mock("../year", () => ({ getDefaultCampYear: () => 2026 }));

function reset(): void {
  sortOrderSpy.mockClear();
  insertSpy.mockClear();
  sortOrderResult = { data: [], error: null };
  insertResult = {
    data: { id: "bin-new", name: "Blue Bin", transport_type: "carrying" },
    error: null,
  };
  insertResultQueue.length = 0;
}

describe("create_bin", () => {
  it("creates a bin with sort_order = 0 when user has no existing bins", async () => {
    reset();
    const { server, tools } = buildServer();
    registerCreateBin(server);
    const result = (await tools
      .get("create_bin")!
      .handler(
        { name: "Blue Bin", transport_type: "carrying" },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      )) as { structuredContent: { id: string; name: string; transport_type: string } };

    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "u1",
        name: "Blue Bin",
        transport_type: "carrying",
        sort_order: 0,
        year: 2026,
      }),
    );
    expect(result.structuredContent).toMatchObject({ id: "bin-new", name: "Blue Bin" });
  });

  it("computes next sort_order from existing max", async () => {
    reset();
    sortOrderResult = { data: [{ sort_order: 2 }], error: null };
    const { server, tools } = buildServer();
    registerCreateBin(server);
    await tools
      .get("create_bin")!
      .handler({ name: "Yellow", transport_type: "shipping" }, { authInfo: { token: "t", extra: { userId: "u1" } } });
    expect(insertSpy).toHaveBeenCalledWith(expect.objectContaining({ sort_order: 3 }));
  });

  it("trims whitespace from name", async () => {
    reset();
    const { server, tools } = buildServer();
    registerCreateBin(server);
    await tools
      .get("create_bin")!
      .handler(
        { name: "  Padded  ", transport_type: "container" },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      );
    expect(insertSpy).toHaveBeenCalledWith(expect.objectContaining({ name: "Padded" }));
  });

  it("rejects an empty name", async () => {
    reset();
    const { server, tools } = buildServer();
    registerCreateBin(server);
    await expect(
      tools
        .get("create_bin")!
        .handler({ name: "   ", transport_type: "carrying" }, { authInfo: { token: "t", extra: { userId: "u1" } } }),
    ).rejects.toThrow();
  });

  it("throws -32001 when authInfo missing", async () => {
    reset();
    const { server, tools } = buildServer();
    registerCreateBin(server);
    await expect(
      tools.get("create_bin")!.handler({ name: "Blue Bin", transport_type: "carrying" }, { authInfo: undefined }),
    ).rejects.toMatchObject({ code: -32001 });
  });

  it("retries on Postgres 23505 (unique_violation) and succeeds on the next attempt", async () => {
    reset();
    // First insert fails with the unique-violation error code, second succeeds.
    insertResultQueue.push({ data: null, error: { message: "duplicate key", code: "23505" } });
    insertResultQueue.push({
      data: { id: "bin-retry-ok", name: "Yellow", transport_type: "shipping" },
      error: null,
    });
    const { server, tools } = buildServer();
    registerCreateBin(server);
    const result = (await tools
      .get("create_bin")!
      .handler(
        { name: "Yellow", transport_type: "shipping" },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      )) as { structuredContent: { id: string } };
    expect(insertSpy).toHaveBeenCalledTimes(2);
    expect(result.structuredContent.id).toBe("bin-retry-ok");
  });

  it("throws -32603 when retry loop exhausts all 5 attempts", async () => {
    reset();
    for (let i = 0; i < 5; i++) {
      insertResultQueue.push({ data: null, error: { message: "duplicate key", code: "23505" } });
    }
    const { server, tools } = buildServer();
    registerCreateBin(server);
    await expect(
      tools
        .get("create_bin")!
        .handler({ name: "Blue", transport_type: "carrying" }, { authInfo: { token: "t", extra: { userId: "u1" } } }),
    ).rejects.toMatchObject({ code: -32603 });
    expect(insertSpy).toHaveBeenCalledTimes(5);
  });

  it("does not retry on non-23505 supabase errors (real failure)", async () => {
    reset();
    insertResultQueue.push({ data: null, error: { message: "permission denied", code: "42501" } });
    const { server, tools } = buildServer();
    registerCreateBin(server);
    await expect(
      tools
        .get("create_bin")!
        .handler({ name: "Red", transport_type: "container" }, { authInfo: { token: "t", extra: { userId: "u1" } } }),
    ).rejects.toThrow();
    expect(insertSpy).toHaveBeenCalledTimes(1);
  });
});
