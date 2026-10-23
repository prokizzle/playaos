import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { registerUpdateItemStatus } from "./update-item-status";

function buildServer() {
  const tools = new Map<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }>();
  const server = {
    registerTool: vi.fn((name: string, _schema: unknown, handler: unknown) => {
      tools.set(name, { handler: handler as never });
    }),
  } as unknown as McpServer;
  return { server, tools };
}

const upsertSpy = vi.fn();
const upsertConflictSpy = vi.fn();
const updateSpy = vi.fn();
const updateEqIdSpy = vi.fn();
const updateEqUserSpy = vi.fn();
let upsertResult: { error: { message: string } | null } = { error: null };
let updateResult: { data: Array<{ id: string }> | null; error: { message: string } | null } = {
  data: [{ id: "row-1" }],
  error: null,
};

vi.mock("../auth", () => ({
  getAuthContext: () => ({
    user: { id: "u1", email: null },
    supabase: {
      from: (table: string) => {
        if (table === "member_packing_items") {
          return {
            upsert: (payload: unknown, opts: unknown) => {
              upsertSpy(payload);
              upsertConflictSpy(opts);
              return Promise.resolve(upsertResult);
            },
          };
        }
        if (table === "member_custom_packing_items") {
          return {
            update: (payload: unknown) => {
              updateSpy(payload);
              return {
                eq: (col: string, val: unknown) => {
                  updateEqIdSpy(col, val);
                  return {
                    eq: (col2: string, val2: unknown) => {
                      updateEqUserSpy(col2, val2);
                      return {
                        eq: () => ({
                          select: () => Promise.resolve(updateResult),
                        }),
                      };
                    },
                  };
                },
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
  upsertSpy.mockClear();
  upsertConflictSpy.mockClear();
  updateSpy.mockClear();
  updateEqIdSpy.mockClear();
  updateEqUserSpy.mockClear();
  upsertResult = { error: null };
  updateResult = { data: [{ id: "row-1" }], error: null };
}

describe("update_item_status", () => {
  it("upserts default item via member_packing_items with onConflict key", async () => {
    resetMocks();
    const { server, tools } = buildServer();
    registerUpdateItemStatus(server);
    const result = (await tools
      .get("update_item_status")!
      .handler(
        { item_id: "00000000-0000-0000-0000-000000000001", is_custom: false, status: "have" },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      )) as { structuredContent: { item_id: string; status: string; updated_at: string } };

    expect(upsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "u1",
        item_id: "00000000-0000-0000-0000-000000000001",
        status: "have",
        year: 2026,
      }),
    );
    expect(upsertConflictSpy).toHaveBeenCalledWith({ onConflict: "user_id,item_id,year" });
    expect(result.structuredContent.item_id).toBe("00000000-0000-0000-0000-000000000001");
    expect(result.structuredContent.status).toBe("have");
    expect(result.structuredContent.updated_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("updates custom item via member_custom_packing_items scoped by id and user_id", async () => {
    resetMocks();
    const { server, tools } = buildServer();
    registerUpdateItemStatus(server);
    await tools
      .get("update_item_status")!
      .handler(
        { item_id: "00000000-0000-0000-0000-000000000002", is_custom: true, status: "need" },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      );
    expect(updateSpy).toHaveBeenCalledWith(expect.objectContaining({ status: "need" }));
    expect(updateEqIdSpy).toHaveBeenCalledWith("id", "00000000-0000-0000-0000-000000000002");
    expect(updateEqUserSpy).toHaveBeenCalledWith("user_id", "u1");
  });

  it("throws -32602 when custom update matches zero rows (bad id or other user)", async () => {
    resetMocks();
    updateResult = { data: [], error: null };
    const { server, tools } = buildServer();
    registerUpdateItemStatus(server);
    await expect(
      tools
        .get("update_item_status")!
        .handler(
          { item_id: "00000000-0000-0000-0000-000000000009", is_custom: true, status: "have" },
          { authInfo: { token: "t", extra: { userId: "u1" } } },
        ),
    ).rejects.toMatchObject({ code: -32602 });
  });

  it("propagates supabase error on default upsert", async () => {
    resetMocks();
    upsertResult = { error: { message: "boom" } };
    const { server, tools } = buildServer();
    registerUpdateItemStatus(server);
    await expect(
      tools
        .get("update_item_status")!
        .handler(
          { item_id: "00000000-0000-0000-0000-000000000003", is_custom: false, status: "nope" },
          { authInfo: { token: "t", extra: { userId: "u1" } } },
        ),
    ).rejects.toThrow();
  });

  it("propagates supabase error on custom update", async () => {
    resetMocks();
    updateResult = { data: null, error: { message: "boom" } };
    const { server, tools } = buildServer();
    registerUpdateItemStatus(server);
    await expect(
      tools
        .get("update_item_status")!
        .handler(
          { item_id: "00000000-0000-0000-0000-000000000004", is_custom: true, status: "nope" },
          { authInfo: { token: "t", extra: { userId: "u1" } } },
        ),
    ).rejects.toThrow();
  });

  it("throws -32001 when authInfo missing", async () => {
    resetMocks();
    const { server, tools } = buildServer();
    registerUpdateItemStatus(server);
    await expect(
      tools
        .get("update_item_status")!
        .handler(
          { item_id: "00000000-0000-0000-0000-000000000005", is_custom: false, status: "have" },
          { authInfo: undefined },
        ),
    ).rejects.toMatchObject({ code: -32001 });
  });
});
