import { __resetPlayaCaches } from "@playa-os/shared/playa";
import { registerPublicTools } from "@playaos/mcp";
import { createMcpHandler } from "mcp-handler";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// Exercise the real transport, tool validation and API reader. Only upstream HTTP is mocked;
// account authorization is covered separately by route.test.ts and mcp-oauth-auth tests.
const handler = createMcpHandler(registerPublicTools);
const upstream = vi.fn<typeof fetch>();
beforeEach(() => {
  __resetPlayaCaches();
  upstream.mockReset();
  vi.stubEnv("BURNING_MAN_API_KEY", "test-only");
  vi.stubGlobal("fetch", upstream);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
async function call(name: string, args: Record<string, unknown>) {
  const response = await handler(
    new Request("https://api.playaos.app/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }),
  );
  expect(response.status).toBe(200);
  const line = (await response.text()).split("\n").find((line) => line.startsWith("data: "));
  if (!line) throw new Error("No SSE response");
  return JSON.parse(line.slice(6)) as {
    result?: { content: Array<{ text: string }>; isError?: boolean };
    error?: unknown;
  };
}
it.each(["event", "art", "camp", "mv"])(
  "round-trips a %s detail over the MCP wire with public projection",
  async (resource) => {
    const uid = resource === "event" ? "event-uid-2026" : "a2IVI0000008m7V2AQ";
    upstream.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            uid,
            year: 2026,
            name: "Name",
            title: "Title",
            contact_email: "private",
            contact: "private",
            tags: ["solar"],
          }),
        ),
    );
    const envelope = await call("playaos_get_bm_resource", { resource, uid });
    expect(envelope.error).toBeUndefined();
    expect(envelope.result?.isError).not.toBe(true);
    const result = JSON.parse(envelope.result?.content[0].text ?? "{}");
    expect(result).toMatchObject({ resource, record: { uid, year: 2026 }, dataStatus: { state: "ok", stale: false } });
    expect(JSON.stringify(result)).not.toContain("private");
    await call("playaos_get_bm_resource", { resource, uid });
    expect(upstream).toHaveBeenCalledTimes(1);
  },
);
it.each([
  ["playaos_list_mutant_vehicles", { year: 2025 }],
  ["playaos_list_art", { limit: 51 }],
  ["playaos_list_bm_camps", { offset: -1 }],
  ["playaos_list_events", { day: "2026-02-30" }],
  ["playaos_get_bm_resource", { resource: "unknown", uid: "valid" }],
  ["playaos_get_bm_resource", { resource: "event", uid: "../camp" }],
] as const)("rejects invalid input to %s before upstream I/O", async (name, args) => {
  const envelope = await call(name, args);
  expect(envelope.error || envelope.result?.isError).toBeTruthy();
  expect(upstream).not.toHaveBeenCalled();
});
