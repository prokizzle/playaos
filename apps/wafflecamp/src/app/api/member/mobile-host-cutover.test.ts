import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  bearer: vi.fn(),
  legacy: vi.fn(() => {
    throw new Error("Legacy factory reached on web host");
  }),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos", resolveBackend: () => "playaos" }));
vi.mock("@/lib/playaos/request", () => ({ getPlayaosBearerMember: mocks.bearer, requirePlayaosMember: mocks.bearer }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.legacy, createServiceClient: mocks.legacy }));
vi.mock("@/lib/supabase/bm-client", () => ({ createBmClient: mocks.legacy }));
vi.mock("@/lib/api/auth", async (original) => ({
  ...(await original<typeof import("@/lib/api/auth")>()),
  getAuthenticatedUser: mocks.legacy,
}));
vi.mock("@/lib/playaos", () => ({ getPlayaos: mocks.legacy }));
vi.mock("@/lib/playaos/client", () => ({ getPlayaos: mocks.legacy }));
const endpoints = [
  ["application", () => import("./application/route"), "GET"],
  ["dues", () => import("./dues/route"), "POST"],
  ["payments", () => import("./payments/route"), "GET"],
  ["events", () => import("./events/route"), "GET"],
  ["rsvp", () => import("./events/rsvp/route"), "POST"],
  ["playa-art", () => import("./playa/art/route"), "GET"],
  ["playa-events", () => import("./playa/events/route"), "GET"],
  ["admin-bikes", () => import("../admin/bikes/route"), "GET"],
  ["admin-notifications", () => import("../admin/notifications/route"), "GET"],
  ["admin-applications", () => import("../admin/applications/route"), "GET"],
] as const;
beforeEach(() => {
  vi.clearAllMocks();
});
describe.each(endpoints)("%s retained mobile host", (_name, load, method) => {
  it("refuses web-host access after authentication without contacting legacy services", async () => {
    mocks.bearer.mockResolvedValue({ member: { id: "m1", role: "admin" }, domains: {} });
    const handlers = await load();
    const handler = (handlers as unknown as Record<string, (request: Request) => Promise<Response>>)[method];
    const response = await handler(
      new Request("https://web.test/api/member/test", { method, headers: { authorization: "Bearer good" } }),
    );
    expect(response.status).toBe(410);
    expect((await response.json()).code).toBe("LEGACY_MOBILE_HOST_REQUIRED");
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("preserves unauthorized 401 instead of falling back", async () => {
    mocks.bearer.mockResolvedValue(null);
    const handlers = await load();
    const handler = (handlers as unknown as Record<string, (request: Request) => Promise<Response>>)[method];
    expect((await handler(new Request("https://web.test/api/member/test", { method }))).status).toBe(401);
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
});

// playa-0i3qp.11.83: dues has no PlayaOS adapter on this host, so an event scope changes nothing.
it("dues still answers 410 when the mobile app sends ?eventId=", async () => {
  mocks.bearer.mockResolvedValue({ member: { id: "m1", role: "member" }, domains: {} });
  const { POST } = await import("./dues/route");
  const response = await POST(
    new Request("https://web.test/api/member/dues?eventId=event-2041", {
      method: "POST",
      headers: { authorization: "Bearer good", "Content-Type": "application/json" },
      body: JSON.stringify({ duesType: "base_dues" }),
    }) as unknown as Parameters<typeof POST>[0],
  );
  expect(response.status).toBe(410);
  expect((await response.json()).code).toBe("LEGACY_MOBILE_HOST_REQUIRED");
  expect(mocks.legacy).not.toHaveBeenCalled();
});
