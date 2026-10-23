import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { registerAssignItemToBin } from "./assign-item-to-bin";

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
const updateSpy = vi.fn();
let binResult: { data: { id: string; name: string; year: number } | null; error: { message: string } | null } = {
  data: { id: "b1", name: "Blue", year: 2026 },
  error: null,
};
// Wrapped in an object so the mock factory closes over a stable reference;
// individual tests mutate `.value` to inject different results.
const existingItemState: { value: { data: { id: string } | null; error: { message: string } | null } } = {
  value: { data: null, error: null },
};
const customOwnerState: { value: { data: { id: string } | null; error: { message: string } | null } } = {
  value: { data: { id: "owned" }, error: null },
};
const insertReturnState: { value: { data: { id: string } | null; error: { message: string } | null } } = {
  value: { data: { id: "bi-new" }, error: null },
};
const updateReturnState: { value: { data: { id: string } | null; error: { message: string } | null } } = {
  value: { data: { id: "bi-existing" }, error: null },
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
                  eq: () => ({
                    maybeSingle: () => Promise.resolve(binResult),
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "member_custom_packing_items") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: () => Promise.resolve(customOwnerState.value),
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "pack_bin_items") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: () => Promise.resolve(existingItemState.value),
                    }),
                  }),
                }),
              }),
            }),
            insert: (payload: unknown) => {
              insertSpy(payload);
              return {
                select: () => ({
                  single: () => Promise.resolve(insertReturnState.value),
                }),
              };
            },
            update: (payload: unknown) => {
              updateSpy(payload);
              return {
                eq: () => ({
                  select: () => ({
                    single: () => Promise.resolve(updateReturnState.value),
                  }),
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

function reset(): void {
  insertSpy.mockClear();
  updateSpy.mockClear();
  binResult = { data: { id: "b1", name: "Blue", year: 2026 }, error: null };
  existingItemState.value = { data: null, error: null };
  customOwnerState.value = { data: { id: "owned" }, error: null };
  insertReturnState.value = { data: { id: "bi-new" }, error: null };
  updateReturnState.value = { data: { id: "bi-existing" }, error: null };
}

describe("assign_item_to_bin", () => {
  it("inserts pack_bin_items row for a default item when no prior assignment", async () => {
    reset();
    const { server, tools } = buildServer();
    registerAssignItemToBin(server);
    const result = (await tools.get("assign_item_to_bin")!.handler(
      {
        bin_id: "00000000-0000-0000-0000-0000000000b1",
        item_id: "00000000-0000-0000-0000-0000000000i1",
        is_custom: false,
      },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as { structuredContent: { bin_item_id: string; bin_name: string; bin_id: string } };
    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        bin_id: "00000000-0000-0000-0000-0000000000b1",
        year: 2026,
        item_id: "00000000-0000-0000-0000-0000000000i1",
      }),
    );
    expect(updateSpy).not.toHaveBeenCalled();
    expect(result.structuredContent).toMatchObject({ bin_item_id: "bi-new", bin_name: "Blue" });
  });

  it("inserts with custom_item_id when is_custom=true", async () => {
    reset();
    const { server, tools } = buildServer();
    registerAssignItemToBin(server);
    await tools.get("assign_item_to_bin")!.handler(
      {
        bin_id: "00000000-0000-0000-0000-0000000000b1",
        item_id: "00000000-0000-0000-0000-0000000000c1",
        is_custom: true,
      },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    );
    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        bin_id: "00000000-0000-0000-0000-0000000000b1",
        year: 2026,
        custom_item_id: "00000000-0000-0000-0000-0000000000c1",
      }),
    );
  });

  it("reassigns existing pack_bin_items row instead of insert", async () => {
    reset();
    existingItemState.value = { data: { id: "bi-existing" }, error: null };
    const { server, tools } = buildServer();
    registerAssignItemToBin(server);
    const result = (await tools.get("assign_item_to_bin")!.handler(
      {
        bin_id: "00000000-0000-0000-0000-0000000000b2",
        item_id: "00000000-0000-0000-0000-0000000000i2",
        is_custom: false,
      },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as { structuredContent: { bin_item_id: string } };
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ bin_id: "00000000-0000-0000-0000-0000000000b2", year: 2026 }),
    );
    expect(insertSpy).not.toHaveBeenCalled();
    expect(result.structuredContent.bin_item_id).toBe("bi-existing");
  });

  it("throws -32602 when bin not found (or not owned by user)", async () => {
    reset();
    binResult = { data: null, error: null };
    const { server, tools } = buildServer();
    registerAssignItemToBin(server);
    await expect(
      tools.get("assign_item_to_bin")!.handler(
        {
          bin_id: "00000000-0000-0000-0000-0000000000b9",
          item_id: "00000000-0000-0000-0000-0000000000i9",
          is_custom: false,
        },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      ),
    ).rejects.toMatchObject({ code: -32602 });
  });

  it("throws -32001 when authInfo missing", async () => {
    reset();
    const { server, tools } = buildServer();
    registerAssignItemToBin(server);
    await expect(
      tools.get("assign_item_to_bin")!.handler(
        {
          bin_id: "00000000-0000-0000-0000-0000000000b1",
          item_id: "00000000-0000-0000-0000-0000000000i1",
          is_custom: false,
        },
        { authInfo: undefined },
      ),
    ).rejects.toMatchObject({ code: -32001 });
  });

  it("rejects custom item that the caller does not own (security regression)", async () => {
    reset();
    customOwnerState.value = { data: null, error: null };
    const { server, tools } = buildServer();
    registerAssignItemToBin(server);
    await expect(
      tools.get("assign_item_to_bin")!.handler(
        {
          bin_id: "00000000-0000-0000-0000-0000000000b1",
          item_id: "00000000-0000-0000-0000-0000000000c2",
          is_custom: true,
        },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      ),
    ).rejects.toMatchObject({ code: -32602 });
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it("throws -32603 when insert returns no row id", async () => {
    reset();
    insertReturnState.value = { data: null, error: null };
    const { server, tools } = buildServer();
    registerAssignItemToBin(server);
    await expect(
      tools.get("assign_item_to_bin")!.handler(
        {
          bin_id: "00000000-0000-0000-0000-0000000000b1",
          item_id: "00000000-0000-0000-0000-0000000000i1",
          is_custom: false,
        },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      ),
    ).rejects.toMatchObject({ code: -32603 });
  });
});
