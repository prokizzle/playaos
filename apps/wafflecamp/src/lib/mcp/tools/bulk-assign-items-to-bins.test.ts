import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { registerBulkAssignItemsToBins } from "./bulk-assign-items-to-bins";

function buildServer() {
  const tools = new Map<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }>();
  const server = {
    registerTool: vi.fn((name: string, _schema: unknown, handler: unknown) => {
      tools.set(name, { handler: handler as never });
    }),
  } as unknown as McpServer;
  return { server, tools };
}

const helperSpy = vi.fn();
const normalizeSpy = vi.fn((f: { code: number; error: string }, _t: string) => ({ code: f.code, error: f.error }));

vi.mock("./_shared/bin-helpers", () => ({
  assignOneItemToBin: (...args: unknown[]) => helperSpy(...args),
  normalizeAssignFailure: (f: { code: number; error: string }, t: string) => normalizeSpy(f, t),
}));
vi.mock("../auth", () => ({
  getAuthContext: () => ({ user: { id: "u1", email: null }, supabase: {} }),
}));
vi.mock("../year", () => ({ getDefaultCampYear: () => 2026 }));

function reset() {
  helperSpy.mockReset();
  normalizeSpy.mockReset();
  normalizeSpy.mockImplementation((f: { code: number; error: string }) => ({ code: f.code, error: f.error }));
}

const OK = (id: string) => ({ ok: true, bin_item_id: id, bin_name: "Blue" });
const ERR = (code: number, error: string) => ({ ok: false, code, error });

describe("bulk_assign_items_to_bins", () => {
  it("succeeds for 3 valid pairs", async () => {
    reset();
    helperSpy.mockResolvedValueOnce(OK("bi-1")).mockResolvedValueOnce(OK("bi-2")).mockResolvedValueOnce(OK("bi-3"));
    const { server, tools } = buildServer();
    registerBulkAssignItemsToBins(server);
    const result = (await tools.get("bulk_assign_items_to_bins")!.handler(
      {
        assignments: [
          {
            bin_id: "00000000-0000-0000-0000-0000000000b1",
            item_id: "00000000-0000-0000-0000-0000000000i1",
            is_custom: false,
          },
          {
            bin_id: "00000000-0000-0000-0000-0000000000b1",
            item_id: "00000000-0000-0000-0000-0000000000i2",
            is_custom: false,
          },
          {
            bin_id: "00000000-0000-0000-0000-0000000000b2",
            item_id: "00000000-0000-0000-0000-0000000000c1",
            is_custom: true,
          },
        ],
      },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as {
      structuredContent: { succeeded: number; failed: number; deduped: number; results: Array<{ status: string }> };
    };
    expect(result.structuredContent.succeeded).toBe(3);
    expect(result.structuredContent.failed).toBe(0);
    expect(result.structuredContent.deduped).toBe(0);
    expect(result.structuredContent.results.map((r) => r.status)).toEqual(["ok", "ok", "ok"]);
  });

  it("reports per-pair error from helper via normalizer", async () => {
    reset();
    helperSpy
      .mockResolvedValueOnce(OK("bi-1"))
      .mockResolvedValueOnce(ERR(-32602, "Bin xyz not found for the current camp year"));
    const { server, tools } = buildServer();
    registerBulkAssignItemsToBins(server);
    const result = (await tools.get("bulk_assign_items_to_bins")!.handler(
      {
        assignments: [
          {
            bin_id: "00000000-0000-0000-0000-0000000000b1",
            item_id: "00000000-0000-0000-0000-0000000000i1",
            is_custom: false,
          },
          {
            bin_id: "00000000-0000-0000-0000-0000000000b9",
            item_id: "00000000-0000-0000-0000-0000000000i2",
            is_custom: false,
          },
        ],
      },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as {
      structuredContent: {
        succeeded: number;
        failed: number;
        results: Array<{ status: string; error_code?: number; error?: string }>;
      };
    };
    expect(result.structuredContent.succeeded).toBe(1);
    expect(result.structuredContent.failed).toBe(1);
    expect(result.structuredContent.results[1]).toMatchObject({ status: "error", error_code: -32602 });
    expect(normalizeSpy).toHaveBeenCalledWith(
      expect.objectContaining({ ok: false, code: -32602 }),
      "bulk_assign_items_to_bins",
    );
  });

  it("dedupes by (item_id, is_custom) — last entry wins", async () => {
    reset();
    helperSpy.mockResolvedValue(OK("bi-x"));
    const { server, tools } = buildServer();
    registerBulkAssignItemsToBins(server);
    const result = (await tools.get("bulk_assign_items_to_bins")!.handler(
      {
        assignments: [
          {
            bin_id: "00000000-0000-0000-0000-000000000bb1",
            item_id: "00000000-0000-0000-0000-0000000000i1",
            is_custom: false,
          },
          {
            bin_id: "00000000-0000-0000-0000-000000000bb2",
            item_id: "00000000-0000-0000-0000-0000000000i1",
            is_custom: false,
          },
        ],
      },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as {
      structuredContent: { succeeded: number; failed: number; deduped: number; results: Array<{ bin_id: string }> };
    };
    expect(result.structuredContent.deduped).toBe(1);
    expect(result.structuredContent.succeeded).toBe(1);
    expect(helperSpy).toHaveBeenCalledTimes(1);
    // The surviving call uses bin_id from the LAST input entry
    expect(helperSpy).toHaveBeenCalledWith(
      {},
      "u1",
      2026,
      expect.objectContaining({ bin_id: "00000000-0000-0000-0000-000000000bb2" }),
    );
  });

  it("treats (item_id, is_custom=false) and (item_id, is_custom=true) as distinct keys", async () => {
    reset();
    helperSpy.mockResolvedValue(OK("bi-y"));
    const { server, tools } = buildServer();
    registerBulkAssignItemsToBins(server);
    const result = (await tools.get("bulk_assign_items_to_bins")!.handler(
      {
        assignments: [
          {
            bin_id: "00000000-0000-0000-0000-000000000bb1",
            item_id: "00000000-0000-0000-0000-0000000000i1",
            is_custom: false,
          },
          {
            bin_id: "00000000-0000-0000-0000-000000000bb2",
            item_id: "00000000-0000-0000-0000-0000000000i1",
            is_custom: true,
          },
        ],
      },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as { structuredContent: { succeeded: number; deduped: number } };
    expect(result.structuredContent.deduped).toBe(0);
    expect(result.structuredContent.succeeded).toBe(2);
    expect(helperSpy).toHaveBeenCalledTimes(2);
  });

  it("empty assignments → throws (Zod min(1))", async () => {
    reset();
    const { server, tools } = buildServer();
    registerBulkAssignItemsToBins(server);
    await expect(
      tools
        .get("bulk_assign_items_to_bins")!
        .handler({ assignments: [] }, { authInfo: { token: "t", extra: { userId: "u1" } } }),
    ).rejects.toThrow();
  });

  it("over 100 assignments → throws (Zod max(100))", async () => {
    reset();
    const assignments = Array.from({ length: 101 }, (_, i) => ({
      bin_id: `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`,
      item_id: `00000000-0000-0000-0000-${String(i + 1000).padStart(12, "0")}`,
      is_custom: false,
    }));
    const { server, tools } = buildServer();
    registerBulkAssignItemsToBins(server);
    await expect(
      tools
        .get("bulk_assign_items_to_bins")!
        .handler({ assignments }, { authInfo: { token: "t", extra: { userId: "u1" } } }),
    ).rejects.toThrow();
  });

  it("throws -32001 when authInfo missing", async () => {
    reset();
    const { server, tools } = buildServer();
    registerBulkAssignItemsToBins(server);
    await expect(
      tools.get("bulk_assign_items_to_bins")!.handler(
        {
          assignments: [
            {
              bin_id: "00000000-0000-0000-0000-0000000000b1",
              item_id: "00000000-0000-0000-0000-0000000000i1",
              is_custom: false,
            },
          ],
        },
        { authInfo: undefined },
      ),
    ).rejects.toMatchObject({ code: -32001 });
  });
});
