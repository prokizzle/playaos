// @vitest-environment node

import { describe, expect, it, vi } from "vitest";

vi.mock("@supabase/supabase-js", () => {
  const fromImpl = (_table: string) => ({
    select: () => ({
      ilike: () => ({
        limit: () =>
          Promise.resolve({
            data: [{ id: "i1", name: "Sun", category_id: "c1", priority: "must" }],
            error: null,
          }),
      }),
      eq: () => ({
        eq: () => ({
          order: () => Promise.resolve({ data: [], error: null }),
        }),
      }),
      order: () => Promise.resolve({ data: [], error: null }),
    }),
  });
  return {
    createClient: vi.fn(() => ({
      auth: {
        getUser: vi.fn(async (token: string) =>
          token === "good"
            ? { data: { user: { id: "u1", email: "a@b.c" } }, error: null }
            : { data: { user: null }, error: { message: "bad" } },
        ),
      },
      from: fromImpl,
    })),
  };
});

async function callRoute(body: object, headers: Record<string, string> = {}): Promise<Response> {
  const { POST } = await import("./route");
  const req = new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify(body),
  });
  return POST(req);
}

// Bump per-test timeout. First call to `import("./route")` cold-loads
// mcp-handler + the MCP SDK + all 12 registered tool modules — exceeded the
// default 10s in CI (cold cache, slower runners).
const TEST_TIMEOUT_MS = 30_000;

describe("/api/mcp route", () => {
  it(
    "lists tools without a token",
    async () => {
      const res = await callRoute({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      });
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain("search_packing_list");
      expect(text).toContain("get_my_packing_list");
      expect(text).toContain("bulk_assign_items_to_bins");
      expect(text).toContain("delete_bin");
      expect(text).toContain("rename_bin");
      expect(text).toContain("merge_bins");
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "calls search_packing_list without a token",
    async () => {
      const res = await callRoute({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "search_packing_list", arguments: { query: "sun" } },
      });
      const text = await res.text();
      expect(res.status).toBe(200);
      expect(text).toContain('"id":"i1"');
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "rejects get_my_packing_list when token missing",
    async () => {
      const res = await callRoute({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_my_packing_list", arguments: {} },
      });
      const text = await res.text();
      expect(text).toMatch(/-32001|Unauthorized|Authentication/i);
    },
    TEST_TIMEOUT_MS,
  );
});
