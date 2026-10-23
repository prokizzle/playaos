import { McpError } from "@modelcontextprotocol/sdk/types.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { logError } from "@/lib/errors/logger";

import { mcpError, requireAuthInfo, throwSupabaseError, unwrapResult } from "./errors";

// Mock the logger so raw error details don't print to stderr during the test run,
// and so we can assert sensitive details are recorded server-side while the
// sanitized message is what the MCP client receives.
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

describe("errors", () => {
  beforeEach(() => {
    vi.mocked(logError).mockClear();
  });

  it("mcpError builds an McpError with the provided code", () => {
    const err = mcpError(-32001, "nope");
    expect(err).toBeInstanceOf(McpError);
    expect(err.code).toBe(-32001);
    expect(err.message).toContain("nope");
  });

  it("unwrapResult returns data on success", () => {
    expect(unwrapResult({ success: true, data: 7 })).toBe(7);
  });

  it("unwrapResult throws -32603 with a sanitized message that does not leak the raw error", () => {
    expect(() => unwrapResult({ success: false, error: "boom", code: "UNKNOWN" }, "demo_tool")).toThrow(McpError);
    try {
      unwrapResult(
        { success: false, error: "duplicate key value violates constraint pack_bins_pkey", code: "UNKNOWN" },
        "demo_tool",
      );
    } catch (err) {
      const e = err as McpError;
      expect(e.code).toBe(-32603);
      expect(e.message).toContain("demo_tool");
      expect(e.message).not.toContain("duplicate key");
      expect(e.message).not.toContain("pack_bins_pkey");
    }
  });

  it("throwSupabaseError does not leak raw Supabase error messages to the client", () => {
    try {
      throwSupabaseError({ message: "permission denied for table member_packing_items" }, "get_my_packing_list");
    } catch (err) {
      const e = err as McpError;
      expect(e.code).toBe(-32603);
      expect(e.message).toContain("get_my_packing_list");
      expect(e.message).not.toContain("permission denied");
      expect(e.message).not.toContain("member_packing_items");
    }
    // Raw details still reach the server-side logger.
    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      expect.objectContaining({ message: "permission denied for table member_packing_items" }),
      expect.objectContaining({ action: "get_my_packing_list", extra: expect.objectContaining({ source: "mcp" }) }),
    );
  });

  it("throwSupabaseError is a no-op when error is null", () => {
    expect(() => throwSupabaseError(null, "any_tool")).not.toThrow();
  });

  it("requireAuthInfo throws -32001 when authInfo missing", () => {
    expect(() => requireAuthInfo(undefined)).toThrow(McpError);
    try {
      requireAuthInfo(undefined);
    } catch (err) {
      expect((err as McpError).code).toBe(-32001);
    }
  });
});
