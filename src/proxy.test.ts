import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetUser } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({
    auth: {
      getUser: mockGetUser,
    },
  })),
}));

beforeEach(() => {
  mockGetUser.mockReset();
  vi.mocked(createServerClient).mockClear();
  mockGetUser.mockResolvedValue({ data: { user: { id: "supabase-user-1" } }, error: null });
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "publishable-key");
});

const { createServerClient } = await import("@supabase/ssr");
const { default: proxy } = await import("./proxy");

function makeRequest(path: string, host = "camp-name.playaos.app") {
  return new NextRequest(`https://${host}${path}`, { headers: { host } });
}

describe("root proxy", () => {
  it("redirects org-host platform routes to app host while preserving path and query", async () => {
    const req = makeRequest("/billing?tab=invoices", "my-camp.playaos.app");

    const res = await proxy(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.playaos.app/billing?tab=invoices");
    expect(mockGetUser).not.toHaveBeenCalled();
  });

  it("redirects platform root to dashboard", async () => {
    const req = makeRequest("/", "app.playaos.app");

    const res = await proxy(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.playaos.app/dashboard");
    expect(mockGetUser).not.toHaveBeenCalled();
  });

  it("rewrites org portal root to camp landing", async () => {
    const req = makeRequest("/", "my-camp.playaos.app");

    const res = await proxy(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-rewrite")).toBe("https://my-camp.playaos.app/camp");
    expect(res.headers.get("x-middleware-request-x-org-host")).toBe("my-camp.playaos.app");
  });

  it("redirects legacy marketing /m to root", async () => {
    const req = makeRequest("/m", "playaos.app");

    const res = await proxy(req);

    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://playaos.app/");
  });

  it("returns gone for retired waitlist routes before auth gating", async () => {
    for (const [host, path] of [
      ["app.playaos.app", "/waitlist"],
      ["my-camp.playaos.app", "/waitlist/foo"],
    ]) {
      const req = makeRequest(path, host);

      const res = await proxy(req);

      expect(res.status).toBe(410);
    }
    expect(mockGetUser).not.toHaveBeenCalled();
  });

  it("redirects marketing-host platform routes to app host while preserving path and query", async () => {
    const req = makeRequest("/dashboard?tab=overview", "playaos.app");

    const res = await proxy(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.playaos.app/dashboard?tab=overview");
    expect(mockGetUser).not.toHaveBeenCalled();
  });

  it("passes marketing root through without rewrite", async () => {
    const req = makeRequest("/", "playaos.app");

    const res = await proxy(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-rewrite")).toBeNull();
  });

  it("allows protected platform routes with a verified Supabase session", async () => {
    const req = makeRequest("/settings", "app.playaos.app");

    const res = await proxy(req);

    expect(res.status).toBe(200);
    expect(mockGetUser).toHaveBeenCalledTimes(1);
    expect(res.headers.get("cache-control")).toBe("private, no-cache, no-store, must-revalidate");
  });

  it("keeps platform sign-up and sign-in routes public", async () => {
    for (const path of ["/sign-up", "/sign-in/tasks/choose-camp"]) {
      const req = makeRequest(path, "app.playaos.app");

      const res = await proxy(req);

      expect(res.status).toBe(200);
    }
    expect(mockGetUser).not.toHaveBeenCalled();
  });

  it("requires auth for paths that only resemble auth routes", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

    for (const path of ["/signage", "/sign/foo", "/loginhelp"]) {
      const req = makeRequest(path, "app.playaos.app");

      const res = await proxy(req);

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe(`https://app.playaos.app/login?return_to=${encodeURIComponent(path)}`);
    }
    expect(mockGetUser).toHaveBeenCalledTimes(3);
  });

  it("scopes Supabase cookies to the base domain only for base-domain org hosts", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "supabase-user-1", app_metadata: { org_id: "org-1" } } },
      error: null,
    });
    const req = makeRequest("/payments", "my-camp.playaos.app");

    const res = await proxy(req);

    expect(res.status).toBe(200);
    expect(vi.mocked(createServerClient)).toHaveBeenCalledWith(
      "https://project.supabase.co",
      "publishable-key",
      expect.objectContaining({
        cookieOptions: expect.objectContaining({ domain: ".playaos.app" }),
      }),
    );
    expect(res.headers.get("x-middleware-request-x-org-host")).toBe("my-camp.playaos.app");
  });

  it("forwards authenticated org context for protected org-host routes", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "supabase-user-1", app_metadata: { org_id: "org-1" } } },
      error: null,
    });
    const req = makeRequest("/payments", "my-camp.playaos.app");

    const res = await proxy(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-request-x-org-host")).toBe("my-camp.playaos.app");
    expect(res.headers.get("x-middleware-request-x-playaos-org-id")).toBe("org-1");
  });

  it("does not forward client-supplied org context for protected org-host routes", async () => {
    const req = new NextRequest("https://my-camp.playaos.app/payments", {
      headers: { host: "my-camp.playaos.app", "x-playaos-org-id": "client-org" },
    });

    const res = await proxy(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://my-camp.playaos.app/login?return_to=%2Fpayments");
    expect(res.headers.get("x-middleware-request-x-playaos-org-id")).toBeNull();
  });

  it("does not set a Supabase cookie domain for custom org hosts", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "supabase-user-1", app_metadata: { org_id: "org-1" } } },
      error: null,
    });
    const req = makeRequest("/payments", "camp.example.com");

    const res = await proxy(req);

    expect(res.status).toBe(200);
    expect(vi.mocked(createServerClient)).toHaveBeenCalledWith(
      "https://project.supabase.co",
      "publishable-key",
      expect.objectContaining({
        cookieOptions: expect.not.objectContaining({ domain: expect.any(String) }),
      }),
    );
    expect(res.headers.get("x-middleware-request-x-org-host")).toBe("camp.example.com");
  });

  it("redirects protected platform routes to login without a Supabase session", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    const req = makeRequest("/settings?tab=profile", "app.playaos.app");

    const res = await proxy(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.playaos.app/login?return_to=%2Fsettings%3Ftab%3Dprofile");
  });
});
