import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  bearer: vi.fn(),
  legacy: vi.fn(() => {
    throw new Error("Legacy auth reached");
  }),
  register: vi.fn(),
  preferences: vi.fn(),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos", resolveBackend: () => "playaos" }));
vi.mock("@/lib/playaos/request", () => ({ getPlayaosBearerMember: mocks.bearer, requirePlayaosMember: mocks.bearer }));
vi.mock("@/lib/api/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/auth")>()),
  getAuthenticatedUser: mocks.legacy,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.legacy, createServiceClient: mocks.legacy }));
vi.mock("@/lib/playaos", () => ({ getPlayaos: mocks.legacy }));
vi.mock("@/lib/playaos/client", () => ({ getPlayaos: mocks.legacy }));
const memberRoutes = [
  ["profile", () => import("./profile/route")],
  ["shifts", () => import("./shifts/route")],
  ["shelter", () => import("./shelter/route")],
  ["directory", () => import("./directory/route")],
  ["documents", () => import("./documents/route")],
  ["whoami", () => import("./whoami/route")],
  ["bikes", () => import("./bikes/route")],
  ["devices", () => import("./devices/route")],
  ["preferences", () => import("./preferences/route")],
  ["notifications", () => import("./notifications/route")],
] as const;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.bearer.mockResolvedValue(null);
});
describe.each(memberRoutes)("%s PlayaOS bearer auth", (_name, load) => {
  it("returns 401 before any legacy factory or domain access", async () => {
    const route = await load();
    const response = await route.GET(new Request("https://camp.test/api/member/devices") as never);
    expect(response.status).toBe(401);
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
});
it("uses the verified member id for registration and preserves response", async () => {
  mocks.register.mockResolvedValue({ id: "device1", registered: true });
  mocks.bearer.mockResolvedValue({
    member: { id: "member1", role: "member" },
    domains: { devices: { register: mocks.register } },
  });
  const { POST } = await import("./devices/route");
  const response = await POST(
    new Request("https://camp.test/api/member/devices", {
      method: "POST",
      headers: { authorization: "Bearer good", "content-type": "application/json" },
      body: JSON.stringify({
        token: "ExponentPushToken[token]",
        platform: "ios",
        environment: "production",
        userId: "forged",
      }),
    }) as never,
  );
  expect(response.status).toBe(201);
  expect(mocks.register).toHaveBeenCalledWith("member1", {
    token: "ExponentPushToken[token]",
    platform: "ios",
    environment: "production",
  });
  expect(await response.json()).toEqual({ id: "device1", registered: true });
  expect(mocks.legacy).not.toHaveBeenCalled();
});
