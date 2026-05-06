import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock validateApiKey before importing the router so the apiKeyAuth
// middleware uses our stub instead of hitting the real DB.
const validateApiKeyMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  };
});

const { realtimeRouter, PUBLIC_CHANNELS } = await import("../realtime.js");
const { errorHandler } = await import("../../../middleware/error-handler.js");

// Attach the global error handler so middleware-thrown errors (Forbidden,
// Unauthenticated, etc.) get mapped to their HTTP status codes instead of
// bubbling as 500. Other routers rely on this being attached at the app
// level — for unit tests against the router in isolation we mirror that.
realtimeRouter.onError(errorHandler);

beforeEach(() => {
  // Default: a fully-scoped key. Individual tests override to restrict.
  validateApiKeyMock.mockResolvedValue({
    orgId: "11111111-1111-1111-1111-111111111111",
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["members:read", "dues:read", "applications:read", "shifts:read"],
    plan: "free",
  });
});

const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

describe("GET /realtime/:channel", () => {
  // Auth enforcement is covered by the wiring guard test + the
  // api-key-auth middleware's own tests. Here we only test channel-
  // dispatch behavior with auth already validated.

  it("returns 400 for a channel not in the public registry (zod enum validation)", async () => {
    // OpenAPIHono validates the `channel` param against the PUBLIC_CHANNELS
    // enum at the zod-openapi layer, returning 400 for unknown values.
    // This is more correct than a custom 404 — clients consuming the
    // OpenAPI spec see the valid set up-front.
    const res = await realtimeRouter.request("/realtime/not-a-real-channel", { headers: AUTH_HEADER });
    expect(res.status).toBe(400);
  });

  it("returns text/event-stream for a known channel", async () => {
    const res = await realtimeRouter.request("/realtime/heartbeat", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/text\/event-stream/);
    // Cancel the body so the streaming loop on the server unwinds — without
    // this the server-side while-loop keeps running and the test hangs.
    await res.body?.cancel();
  });

  it("emits at least one heartbeat event on the heartbeat channel", async () => {
    const res = await realtimeRouter.request("/realtime/heartbeat", { headers: AUTH_HEADER });
    const reader = res.body?.getReader();
    if (!reader) throw new Error("expected response body");
    const chunk = await reader.read();
    // jsdom and Node have separate Uint8Array references; instanceof would
    // false-negative. Decode directly and assert on the text instead.
    const text = new TextDecoder().decode(chunk.value);
    // SSE wire format: `event: <name>\ndata: <payload>\nid: <n>\n\n`
    expect(text).toMatch(/event: heartbeat/);
    expect(text).toMatch(/data: \{"ts":/);
    await reader.cancel();
  });

  it("emits an info event on a registered-but-unwired domain channel", async () => {
    const res = await realtimeRouter.request("/realtime/dues.updates", { headers: AUTH_HEADER });
    const reader = res.body?.getReader();
    if (!reader) throw new Error("expected response body");
    const chunk = await reader.read();
    const text = new TextDecoder().decode(chunk.value);
    expect(text).toMatch(/event: info/);
    expect(text).toMatch(/not yet wired/);
    await reader.cancel();
  });

  it("returns 403 when the key lacks the channel's required scope", async () => {
    // Key has only members:read — should be rejected on dues.updates.
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: "11111111-1111-1111-1111-111111111111",
      keyId: "22222222-2222-2222-2222-222222222222",
      scopes: ["members:read"],
      plan: "free",
    });
    const res = await realtimeRouter.request("/realtime/dues.updates", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
  });

  it("allows heartbeat with no scopes (sanity-check channel is open to any valid key)", async () => {
    validateApiKeyMock.mockResolvedValueOnce({
      orgId: "11111111-1111-1111-1111-111111111111",
      keyId: "22222222-2222-2222-2222-222222222222",
      scopes: [],
      plan: "free",
    });
    const res = await realtimeRouter.request("/realtime/heartbeat", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    await res.body?.cancel();
  });

  it("exports the public channel list with the documented names", () => {
    expect(PUBLIC_CHANNELS).toContain("heartbeat");
    expect(PUBLIC_CHANNELS).toContain("dues.updates");
    expect(PUBLIC_CHANNELS).toContain("members.joined");
    expect(PUBLIC_CHANNELS).toContain("applications.submitted");
  });
});
