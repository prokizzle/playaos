import { NextRequest } from "next/server";

import { afterEach, describe, expect, it, vi } from "vitest";

import { legacyWriteFreezeResponse } from "./legacy-write-freeze";

const mocks = vi.hoisted(() => ({ backend: vi.fn(() => "legacy") }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: mocks.backend }));

afterEach(() => {
  vi.unstubAllEnvs();
  mocks.backend.mockReturnValue("legacy");
});

describe("legacy write-freeze ingress", () => {
  it("is off by default", () => {
    expect(
      legacyWriteFreezeResponse(new NextRequest("https://wafflecamp.com/api/apply", { method: "POST" })),
    ).toBeNull();
  });

  it.each([
    "/api/member/profile",
    "/api/admin/applications",
    "/api/booking",
    "/api/mcp",
    "/api/unsubscribe",
  ])("blocks legacy human API %s even without a bearer header", async (path) => {
    vi.stubEnv("LEGACY_WRITE_FREEZE", "true");
    const response = legacyWriteFreezeResponse(new NextRequest(`https://wafflecamp.com${path}`, { method: "POST" }));
    expect(response?.status).toBe(503);
    expect(await response?.json()).toMatchObject({ code: "LEGACY_WRITE_FREEZE" });
    expect(response?.headers.get("Cache-Control")).toBe("no-store");
    expect(response?.headers.get("Retry-After")).toBe("3600");
  });

  it("returns a response instead of forwarding a server-action POST", async () => {
    vi.stubEnv("LEGACY_WRITE_FREEZE", "true");
    const response = legacyWriteFreezeResponse(
      new NextRequest("https://wafflecamp.com/member/profile", {
        method: "POST",
        headers: { "next-action": "action-id" },
      }),
    );
    expect(response?.status).toBe(503);
    expect(response?.headers.has("x-middleware-rewrite")).toBe(false);
    expect(await response?.json()).toMatchObject({ code: "LEGACY_WRITE_FREEZE" });
  });

  it("rewrites browser reads to the database-free maintenance page", () => {
    vi.stubEnv("LEGACY_WRITE_FREEZE", "true");
    const response = legacyWriteFreezeResponse(new NextRequest("https://wafflecamp.com/admin?filter=active"));
    expect(response?.status).toBe(503);
    expect(response?.headers.get("x-middleware-rewrite")).toBe("https://wafflecamp.com/maintenance");
  });

  it.each([
    "/api/cron/reminders",
    "/api/webhooks/givebutter",
    "/api/queue/email",
    "/monitoring",
  ])("leaves owned system ingress %s to its existing authentication", (path) => {
    vi.stubEnv("LEGACY_WRITE_FREEZE", "true");
    expect(legacyWriteFreezeResponse(new NextRequest(`https://wafflecamp.com${path}`, { method: "POST" }))).toBeNull();
  });

  it.each([
    "/api/cronicle",
    "/api/webhooks-pretend",
    "/api/queue-bypass",
    "/monitoring-fake",
  ])("does not exempt prefix lookalike %s", (path) => {
    vi.stubEnv("LEGACY_WRITE_FREEZE", "true");
    expect(legacyWriteFreezeResponse(new NextRequest(`https://wafflecamp.com${path}`))?.status).toBe(503);
  });

  it.each(["/maintenance", "/icon.webp"])("permits the maintenance resource %s for reads only", (path) => {
    vi.stubEnv("LEGACY_WRITE_FREEZE", "true");
    expect(legacyWriteFreezeResponse(new NextRequest(`https://wafflecamp.com${path}`))?.status).toBe(200);
    expect(
      legacyWriteFreezeResponse(new NextRequest(`https://wafflecamp.com${path}`, { method: "POST" }))?.status,
    ).toBe(503);
  });

  it("does not freeze the new PlayaOS-backed Waffles website", () => {
    vi.stubEnv("LEGACY_WRITE_FREEZE", "true");
    mocks.backend.mockReturnValue("playaos");
    expect(
      legacyWriteFreezeResponse(new NextRequest("https://wafflecamp.com/api/member/profile", { method: "PATCH" })),
    ).toBeNull();
  });
});
