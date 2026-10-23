import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { updateSession } from "@/lib/supabase/middleware";

import { config, proxy } from "./proxy";

vi.mock("@/lib/supabase/middleware", () => ({
  updateSession: vi.fn(async () => new Response("app", { status: 200 })),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "legacy" }));

const mockedUpdateSession = vi.mocked(updateSession);

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => vi.unstubAllEnvs());

describe("proxy maintenance gate", () => {
  it.each([
    "/api/member/photos/photo.png",
    "/api/booking",
    "/member/packing/bin.jpg",
  ])("matches and blocks legacy frozen path %s before privileged helpers", async (path) => {
    vi.stubEnv("LEGACY_WRITE_FREEZE", "true");
    expect(unstable_doesMiddlewareMatch({ config, url: `https://wafflecamp.com${path}` })).toBe(true);
    const response = await proxy(new NextRequest(`https://wafflecamp.com${path}`, { method: "POST" }));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "LEGACY_WRITE_FREEZE" });
    expect(mockedUpdateSession).not.toHaveBeenCalled();
  });

  it("keeps image-like member API paths behind mobile maintenance", async () => {
    vi.stubEnv("MOBILE_MAINTENANCE_MODE", "true");
    const response = await proxy(
      new NextRequest("https://wafflecamp.com/api/member/photos/photo.png", {
        headers: { authorization: "Bearer token" },
      }),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "MOBILE_MAINTENANCE" });
  });

  it("serves maintenance resources without accessing the legacy session", async () => {
    vi.stubEnv("LEGACY_WRITE_FREEZE", "true");
    expect((await proxy(new NextRequest("https://wafflecamp.com/maintenance"))).status).toBe(200);
    expect((await proxy(new NextRequest("https://wafflecamp.com/icon.webp"))).status).toBe(200);
    expect(mockedUpdateSession).not.toHaveBeenCalled();
  });

  it.each([
    "/api/member/profile",
    "/api/admin/applications",
    "/api/member",
  ])("blocks mobile API %s before authentication or domain writes", async (path) => {
    vi.stubEnv("MOBILE_MAINTENANCE_MODE", "true");
    const response = await proxy(
      new NextRequest(`https://wafflecamp.com${path}`, {
        method: "POST",
        headers: { authorization: "Bearer mobile-token" },
      }),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "MOBILE_MAINTENANCE" });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Retry-After")).toBe("3600");
    expect(mockedUpdateSession).not.toHaveBeenCalled();
  });

  it("leaves bearer authentication to mobile routes when maintenance is off", async () => {
    vi.stubEnv("MOBILE_MAINTENANCE_MODE", "false");
    const response = await proxy(new NextRequest("https://wafflecamp.com/api/member/profile"));
    expect(response.status).toBe(200);
    expect(mockedUpdateSession).not.toHaveBeenCalled();
  });

  it("allows cookie-based browser adapters to retain their own authentication during mobile maintenance", async () => {
    vi.stubEnv("MOBILE_MAINTENANCE_MODE", "true");
    const response = await proxy(
      new NextRequest("https://wafflecamp.com/api/member/profile", {
        headers: { cookie: "playaos_session=sealed" },
      }),
    );
    expect(response.status).toBe(200);
    expect(mockedUpdateSession).not.toHaveBeenCalled();
  });

  it("does not disable cron or webhooks with the mobile flag", async () => {
    vi.stubEnv("MOBILE_MAINTENANCE_MODE", "true");
    const response = await proxy(new NextRequest("https://wafflecamp.com/api/webhooks/givebutter"));
    expect(response.status).toBe(200);
    expect(mockedUpdateSession).not.toHaveBeenCalled();
  });

  it("refreshes the session and passes through when MAINTENANCE_MODE is off", async () => {
    vi.stubEnv("MAINTENANCE_MODE", "");
    const response = await proxy(new NextRequest("https://wafflecamp.com/member/dashboard"));
    expect(response.status).toBe(200);
    expect(mockedUpdateSession).toHaveBeenCalledOnce();
  });

  it("returns 503 + Retry-After for page requests when on, without touching Supabase", async () => {
    vi.stubEnv("MAINTENANCE_MODE", "true");
    const response = await proxy(new NextRequest("https://wafflecamp.com/member/dashboard"));
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("3600");
    expect(mockedUpdateSession).not.toHaveBeenCalled();
  });

  it("serves /maintenance without a session refresh (the database may be down)", async () => {
    vi.stubEnv("MAINTENANCE_MODE", "true");
    const response = await proxy(new NextRequest("https://wafflecamp.com/maintenance"));
    expect(response.status).toBe(200);
    expect(mockedUpdateSession).not.toHaveBeenCalled();
  });

  it("does not gate /api routes (cron, webhooks)", async () => {
    vi.stubEnv("MAINTENANCE_MODE", "true");
    const response = await proxy(new NextRequest("https://wafflecamp.com/api/cron/reminders"));
    expect(response.status).toBe(200);
    expect(mockedUpdateSession).not.toHaveBeenCalled();
  });
});
