import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession, mockGetUser, mockVerifySupabaseJwt, mockSupabaseClaimsToOrgContext } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockGetUser: vi.fn(),
  mockVerifySupabaseJwt: vi.fn(),
  mockSupabaseClaimsToOrgContext: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({
    auth: {
      getSession: mockGetSession,
      getUser: mockGetUser,
    },
  })),
}));

vi.mock("@playa-os/auth/supabase", () => ({
  extractBearerToken: (header: string | null | undefined) => {
    if (!header?.startsWith("Bearer ")) return null;
    const token = header.slice("Bearer ".length).trim();
    return token.length > 0 ? token : null;
  },
  looksLikeSupabaseJwt: (token: string) => token === "supabase-token",
  verifySupabaseJwt: (...args: unknown[]) => mockVerifySupabaseJwt(...args),
  supabaseClaimsToOrgContext: (...args: unknown[]) => mockSupabaseClaimsToOrgContext(...args),
}));

const { default: middleware } = await import("./middleware");

function makeRequest(
  pathname: string,
  host = "camp-name.playaos.app",
  headers: Record<string, string> = {},
  method = "GET",
) {
  return new NextRequest(`https://${host}${pathname}`, { method, headers: { host, ...headers } });
}

function mockValidSupabaseClaims() {
  mockVerifySupabaseJwt.mockResolvedValue({
    ok: true,
    claims: {
      sub: "00000000-0000-4000-8000-000000000001",
      aud: "authenticated",
      iss: "https://project.supabase.co/auth/v1",
      exp: 1,
      iat: 1,
      role: "authenticated",
    },
  });
  mockSupabaseClaimsToOrgContext.mockReturnValue({
    ok: true,
    context: {
      supabaseUserId: "00000000-0000-4000-8000-000000000001",
      orgId: "00000000-0000-4000-8000-000000000002",
      profileId: "00000000-0000-4000-8000-000000000003",
      role: "member",
      email: "member@example.com",
      clientId: "oauth-client-1",
    },
  });
}

describe("portal middleware", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable-key");
    mockGetSession.mockReset();
    mockGetUser.mockReset();
    mockVerifySupabaseJwt.mockReset();
    mockSupabaseClaimsToOrgContext.mockReset();
    mockGetSession.mockResolvedValue({ data: { session: null }, error: null });
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    mockVerifySupabaseJwt.mockResolvedValue({ ok: false, reason: "invalid_signature" });
  });

  it("passes /login without checking Supabase auth", async () => {
    const req = makeRequest("/login");
    await middleware(req);
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  it("passes signed shelter confirmations without checking Supabase auth", async () => {
    const response = await middleware(makeRequest("/confirm/shelter/signed-token"));
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBeNull();
  });

  it("passes /apply without checking Supabase auth", async () => {
    const req = makeRequest("/apply");
    await middleware(req);
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  it("passes webhooks without checking Supabase auth", async () => {
    const req = makeRequest("/api/webhooks/givebutter", "my-camp.playaos.app");
    const res = await middleware(req);

    expect(mockGetSession).not.toHaveBeenCalled();
    expect(res.status).not.toBe(307);
    expect(res.headers.get("location")).toBeNull();
  });

  it("redirects protected routes without a Supabase session", async () => {
    const req = makeRequest("/admin/dashboard");
    const res = await middleware(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login");
    expect(res.headers.get("location")).toContain("redirect=%2Fadmin%2Fdashboard");
  });

  describe("signed-out return path (playa-0i3qp.11.121)", () => {
    const EVENT_ID = "7b0c3f1e-2d4a-4c8b-9e6f-1a2b3c4d5e6f";
    const returnTo = async (pathAndQuery: string) => {
      const res = await middleware(makeRequest(pathAndQuery));
      expect(res.status).toBe(307);
      const location = res.headers.get("location");
      if (!location) throw new Error("no redirect");
      return new URL(location).searchParams.get("redirect");
    };

    it("keeps a single valid eventId so the deep link reopens its event after login", async () => {
      expect(await returnTo(`/member/bike-interest?eventId=${EVENT_ID}`)).toBe(
        `/member/bike-interest?eventId=${EVENT_ID}`,
      );
    });

    it("drops every other parameter alongside the eventId", async () => {
      expect(await returnTo(`/member/bike-interest?next=https://evil.example&eventId=${EVENT_ID}&year=2026`)).toBe(
        `/member/bike-interest?eventId=${EVENT_ID}`,
      );
    });

    it.each([
      ["a malformed eventId", "/member/bike-interest?eventId=not-an-id"],
      ["a repeated eventId", `/member/bike-interest?eventId=${EVENT_ID}&eventId=${EVENT_ID}`],
      ["an empty eventId", "/member/bike-interest?eventId="],
      ["only other parameters", "/member/bike-interest?utm_source=email"],
      ["a malformed year", "/member/bike-interest?year=26"],
      ["a repeated year", "/member/bike-interest?year=2026&year=2026"],
      ["an empty year", "/member/bike-interest?year="],
    ])("returns to the path alone for %s", async (_label, pathAndQuery) => {
      expect(await returnTo(pathAndQuery)).toBe("/member/bike-interest");
    });

    it("keeps a single valid year on a member path so a year link survives login (playa-0i3qp.11.124)", async () => {
      expect(await returnTo("/member/bike-interest?year=2026&utm_source=email")).toBe(
        "/member/bike-interest?year=2026",
      );
    });

    it("drops a year outside /member, where a year is not a selection", async () => {
      expect(await returnTo("/admin/dashboard?year=2026")).toBe("/admin/dashboard");
    });
  });

  it("returns 401 (not a cross-origin redirect) for unauthenticated RSC requests", async () => {
    // RSC navigations/prefetches are fetch()-based and cannot follow the
    // cross-origin /login -> auth-app redirect (CORS), which silently kills the
    // navigation. A 401 lets the App Router drop a failed prefetch and fall back
    // to a full-page navigation on a real click.
    const req = makeRequest("/admin/accounts", "my-camp.playaos.app", { rsc: "1" });
    const res = await middleware(req);
    expect(res.status).toBe(401);
    expect(res.headers.get("location")).toBeNull();
  });

  it("allows protected routes with verified Supabase bearer auth", async () => {
    mockValidSupabaseClaims();
    const req = makeRequest("/api/member/whoami", "my-camp.playaos.app", { authorization: "Bearer supabase-token" });

    const res = await middleware(req);

    expect(mockGetSession).not.toHaveBeenCalled();
    expect(res.headers.get("x-middleware-request-x-playaos-auth-provider")).toBe("supabase");
    expect(res.headers.get("x-middleware-request-x-playaos-org-id")).toBe("00000000-0000-4000-8000-000000000002");
  });

  it("forwards an explicit event URL over a remembered preference and replaces spoofed headers", async () => {
    mockValidSupabaseClaims();
    const eventId = "00000000-0000-4000-8000-000000000099";
    const req = makeRequest(`/member/dashboard?eventId=${eventId}`, "my-camp.playaos.app", {
      authorization: "Bearer supabase-token",
      cookie: "playaos-event-context=00000000-0000-4000-8000-000000000088",
      "x-playaos-event-id": "spoofed-event",
      "x-playaos-event-context-source": "preference",
    });

    const res = await middleware(req);

    expect(res.headers.get("x-middleware-request-x-playaos-event-id")).toBe(eventId);
    expect(res.headers.get("x-middleware-request-x-playaos-event-context-source")).toBe("url");
    // playa-0i3qp.11.124: /member/* remembers only after the shell rendered ready under it.
    expect(res.cookies.get("playaos-event-context")).toBeUndefined();
  });

  it("remembers an admin's explicit event URL as an httpOnly host cookie", async () => {
    mockValidSupabaseClaims();
    const eventId = "00000000-0000-4000-8000-000000000099";
    const req = makeRequest(`/admin/dashboard?eventId=${eventId}`, "my-camp.playaos.app", {
      authorization: "Bearer supabase-token",
      cookie: "playaos-event-context=00000000-0000-4000-8000-000000000088",
    });

    const res = await middleware(req);

    expect(res.headers.get("x-middleware-request-x-playaos-event-id")).toBe(eventId);
    expect(res.cookies.get("playaos-event-context")?.value).toBe(eventId);
    expect(res.cookies.get("playaos-event-context")?.httpOnly).toBe(true);
    expect(res.cookies.get("playaos-event-context")?.domain).toBeUndefined();
  });

  it.each([
    "/api/member/directory",
    "/api/member/shifts",
    "/api/member/dues",
    "/api/member/payments",
    "/api/member/shelter",
  ])("forwards ?eventId= on a Bearer %s request, so the route reads that event", async (path) => {
    // playa-0i3qp.11.2.25: mobile clients select an event only through this query parameter.
    mockValidSupabaseClaims();
    const eventId = "00000000-0000-4000-8000-000000000099";
    const req = makeRequest(`${path}?eventId=${eventId}`, "my-camp.playaos.app", {
      authorization: "Bearer supabase-token",
      "x-playaos-event-id": "spoofed-event",
    });

    const res = await middleware(req);

    expect(res.headers.get("x-middleware-request-x-playaos-event-id")).toBe(eventId);
    expect(res.headers.get("x-middleware-request-x-playaos-event-context-source")).toBe("url");
  });

  it("rejects a repeated admin eventId and keeps the remembered preference (Copilot r4558693695)", async () => {
    mockValidSupabaseClaims();
    const first = "00000000-0000-4000-8000-000000000099";
    const req = makeRequest(
      `/admin/dashboard?eventId=${first}&eventId=00000000-0000-4000-8000-000000000066`,
      "my-camp.playaos.app",
      {
        authorization: "Bearer supabase-token",
        cookie: "playaos-event-context=00000000-0000-4000-8000-000000000088",
      },
    );

    const res = await middleware(req);

    expect(res.headers.get("x-middleware-request-x-playaos-event-id")).toBe("00000000-0000-0000-0000-000000000000");
    expect(res.cookies.get("playaos-event-context")).toBeUndefined();
  });

  it("uses a remembered event preference when the URL has no event id", async () => {
    mockValidSupabaseClaims();
    const eventId = "00000000-0000-4000-8000-000000000077";
    const req = makeRequest("/member/dashboard", "my-camp.playaos.app", {
      authorization: "Bearer supabase-token",
      cookie: `playaos-event-context=${eventId}`,
      "x-playaos-event-id": "spoofed-event",
    });

    const res = await middleware(req);

    expect(res.headers.get("x-middleware-request-x-playaos-event-id")).toBe(eventId);
    expect(res.headers.get("x-middleware-request-x-playaos-event-context-source")).toBe("preference");
    expect(res.cookies.get("playaos-event-context")).toBeUndefined();
  });

  // playa-0i3qp.11.136: the cookie is the last event any tab selected, not the event the form that
  // sent a write rendered. With cookie B and no ?eventId=, a member write never lands in B: it reads
  // the configured year, as a cookie-less mobile call does.
  describe("member API writes never fall back to the remembered event", () => {
    const COOKIE_EVENT_B = "00000000-0000-4000-8000-0000000000bb";
    const EXPLICIT_EVENT_A = "00000000-0000-4000-8000-0000000000aa";

    it.each([
      ["POST", "/api/member/bikes"],
      ["POST", "/api/member/documents/sign"],
      ["POST", "/api/member/dues"],
      ["PATCH", "/api/member/packing"],
      ["PATCH", "/api/member/profile"],
      ["POST", "/api/member/shelter"],
      ["DELETE", "/api/member/shelter"],
    ])("%s %s with cookie B and no eventId forwards no event", async (method, path) => {
      mockValidSupabaseClaims();
      const req = makeRequest(
        path,
        "my-camp.playaos.app",
        { authorization: "Bearer supabase-token", cookie: `playaos-event-context=${COOKIE_EVENT_B}` },
        method,
      );

      const res = await middleware(req);

      expect(res.headers.get("x-middleware-request-x-playaos-event-id")).toBeNull();
      expect(res.headers.get("x-middleware-request-x-playaos-event-context-source")).toBeNull();
    });

    it("still forwards an explicit eventId on a write", async () => {
      mockValidSupabaseClaims();
      const req = makeRequest(
        `/api/member/dues?eventId=${EXPLICIT_EVENT_A}`,
        "my-camp.playaos.app",
        { authorization: "Bearer supabase-token", cookie: `playaos-event-context=${COOKIE_EVENT_B}` },
        "POST",
      );

      const res = await middleware(req);

      expect(res.headers.get("x-middleware-request-x-playaos-event-id")).toBe(EXPLICIT_EVENT_A);
      expect(res.headers.get("x-middleware-request-x-playaos-event-context-source")).toBe("url");
    });

    it.each(["/api/member/shelters?ownerId=owner-1", "/api/member/directory?q=pat"])(
      "keeps the cookie fallback for a GET read (%s)",
      async (path) => {
        mockValidSupabaseClaims();
        const req = makeRequest(path, "my-camp.playaos.app", {
          authorization: "Bearer supabase-token",
          cookie: `playaos-event-context=${COOKIE_EVENT_B}`,
        });

        const res = await middleware(req);

        expect(res.headers.get("x-middleware-request-x-playaos-event-id")).toBe(COOKIE_EVENT_B);
        expect(res.headers.get("x-middleware-request-x-playaos-event-context-source")).toBe("preference");
      },
    );
  });

  it("clears an admin's remembered event when eventId is explicitly empty", async () => {
    mockValidSupabaseClaims();
    const req = makeRequest("/admin/dashboard?eventId=", "my-camp.playaos.app", {
      authorization: "Bearer supabase-token",
      cookie: "playaos-event-context=00000000-0000-4000-8000-000000000077",
    });

    const res = await middleware(req);

    expect(res.headers.get("x-middleware-request-x-playaos-event-id")).toBeNull();
    expect(res.cookies.get("playaos-event-context")?.maxAge).toBe(0);
  });

  it.each(["/member/dashboard?eventId=", "/member/dashboard?year="])(
    "marks an explicit empty member selection (%s) as a URL clear without touching the cookie",
    async (pathAndQuery) => {
      mockValidSupabaseClaims();
      const req = makeRequest(pathAndQuery, "my-camp.playaos.app", {
        authorization: "Bearer supabase-token",
        cookie: "playaos-event-context=00000000-0000-4000-8000-000000000077",
      });

      const res = await middleware(req);

      expect(res.headers.get("x-middleware-request-x-playaos-event-id")).toBeNull();
      expect(res.headers.get("x-middleware-request-x-playaos-selected-year")).toBeNull();
      expect(res.headers.get("x-middleware-request-x-playaos-event-context-source")).toBe("url");
      expect(res.cookies.get("playaos-event-context")).toBeUndefined();
    },
  );

  it.each(["bad%0Aid", "snowman-%E2%98%83"])(
    "forwards malformed explicit event IDs as a safe miss and does not persist them (%s)",
    async (eventId) => {
      mockValidSupabaseClaims();
      const req = makeRequest(`/member/dashboard?eventId=${eventId}`, "my-camp.playaos.app", {
        authorization: "Bearer supabase-token",
        cookie: "playaos-event-context=00000000-0000-4000-8000-000000000077",
      });

      const res = await middleware(req);

      expect(res.headers.get("x-middleware-request-x-playaos-event-id")).toBe("00000000-0000-0000-0000-000000000000");
      expect(res.headers.get("x-middleware-request-x-playaos-event-context-source")).toBe("url");
      expect(res.cookies.get("playaos-event-context")).toBeUndefined();
    },
  );

  it("ignores a malformed remembered event cookie without forwarding it", async () => {
    mockValidSupabaseClaims();
    const req = makeRequest("/member/dashboard", "my-camp.playaos.app", {
      authorization: "Bearer supabase-token",
      cookie: "playaos-event-context=bad%0Aid",
    });

    const res = await middleware(req);

    expect(res.headers.get("x-middleware-request-x-playaos-event-id")).toBeNull();
    expect(res.headers.get("x-middleware-request-x-playaos-event-context-source")).toBeNull();
  });

  describe("year selection and remembering (playa-0i3qp.11.124)", () => {
    const EVENT_ID = "00000000-0000-4000-8000-000000000099";
    const REMEMBERED = "00000000-0000-4000-8000-000000000077";
    const bearer = (headers: Record<string, string> = {}) => ({ authorization: "Bearer supabase-token", ...headers });
    const forwarded = (res: Response, name: string) => res.headers.get(`x-middleware-request-${name}`);

    beforeEach(() => mockValidSupabaseClaims());

    it("forwards a bare ?year= on /member/* as the selected year and never writes the cookie", async () => {
      const res = await middleware(makeRequest("/member/bike-interest?year=2026", "my-camp.playaos.app", bearer()));

      expect(forwarded(res, "x-playaos-selected-year")).toBe("2026");
      expect(forwarded(res, "x-playaos-event-context-source")).toBe("url");
      expect(forwarded(res, "x-playaos-event-id")).toBeNull();
      expect(res.cookies.get("playaos-event-context")).toBeUndefined();
    });

    it.each(["/admin/dues?year=2026", "/api/member/dashboard?year=2026"])(
      "does not treat ?year= as a selection outside /member/* (%s)",
      async (pathAndQuery) => {
        const res = await middleware(makeRequest(pathAndQuery, "my-camp.playaos.app", bearer()));

        expect(forwarded(res, "x-playaos-selected-year")).toBeNull();
        expect(forwarded(res, "x-playaos-event-id")).toBeNull();
      },
    );

    it("lets ?eventId= win over ?year=, and ?year= win over the remembered cookie", async () => {
      const both = await middleware(
        makeRequest(`/member/profile?year=2026&eventId=${EVENT_ID}`, "my-camp.playaos.app", bearer()),
      );
      expect(forwarded(both, "x-playaos-event-id")).toBe(EVENT_ID);
      expect(forwarded(both, "x-playaos-selected-year")).toBeNull();

      const overCookie = await middleware(
        makeRequest(
          "/member/profile?year=2026",
          "my-camp.playaos.app",
          bearer({ cookie: `playaos-event-context=${REMEMBERED}` }),
        ),
      );
      expect(forwarded(overCookie, "x-playaos-selected-year")).toBe("2026");
      expect(forwarded(overCookie, "x-playaos-event-id")).toBeNull();
    });

    it.each([
      ["a repeated year", "/member/profile?year=2026&year=2026"],
      ["a two-digit year", "/member/profile?year=26"],
      ["a padded year", "/member/profile?year=%202026"],
      ["a year below the range", "/member/profile?year=1999"],
      ["a year above the range", "/member/profile?year=2101"],
      // Copilot r4558693695: the count is checked before precedence, never the first value.
      ["a repeated eventId", `/member/bike-interest?eventId=${EVENT_ID}&eventId=${REMEMBERED}`],
      ["a repeated eventId whose first value is empty", `/member/bike-interest?eventId=&eventId=${EVENT_ID}`],
      ["a repeated eventId beside a valid year", `/member/profile?eventId=${EVENT_ID}&eventId=${EVENT_ID}&year=2026`],
    ])("forwards %s as the not-found sentinel", async (_label, pathAndQuery) => {
      const res = await middleware(makeRequest(pathAndQuery, "my-camp.playaos.app", bearer()));

      expect(forwarded(res, "x-playaos-event-id")).toBe("00000000-0000-0000-0000-000000000000");
      expect(forwarded(res, "x-playaos-event-context-source")).toBe("url");
      expect(forwarded(res, "x-playaos-selected-year")).toBeNull();
    });

    it("strips a client-sent selected-year header", async () => {
      const res = await middleware(
        makeRequest("/member/dashboard", "my-camp.playaos.app", bearer({ "x-playaos-selected-year": "2031" })),
      );

      expect(forwarded(res, "x-playaos-selected-year")).toBeNull();
    });

    it("forwards a remembered year:<Y> on /member/* only, as a preference", async () => {
      const cookie = "playaos-event-context=year:2026";
      const member = await middleware(makeRequest("/member/dashboard", "my-camp.playaos.app", bearer({ cookie })));
      expect(forwarded(member, "x-playaos-selected-year")).toBe("2026");
      expect(forwarded(member, "x-playaos-event-context-source")).toBe("preference");

      const admin = await middleware(makeRequest("/admin/dashboard", "my-camp.playaos.app", bearer({ cookie })));
      expect(forwarded(admin, "x-playaos-selected-year")).toBeNull();
      expect(forwarded(admin, "x-playaos-event-context-source")).toBeNull();
    });

    it.each([
      ["an unknown event", `/member/profile?eventId=${EVENT_ID}`],
      ["another camp year", "/member/bike-interest?year=2025"],
    ])("never remembers a rejected %s, so the next paramless request keeps the old preference", async (_l, link) => {
      const cookie = `playaos-event-context=${REMEMBERED}`;
      const rejected = await middleware(makeRequest(link, "my-camp.playaos.app", bearer({ cookie })));
      expect(rejected.cookies.get("playaos-event-context")).toBeUndefined();

      const next = await middleware(makeRequest("/member/dashboard", "my-camp.playaos.app", bearer({ cookie })));
      expect(forwarded(next, "x-playaos-event-id")).toBe(REMEMBERED);
      expect(forwarded(next, "x-playaos-event-context-source")).toBe("preference");
    });

    it.each(["/member/dashboard", "/api/member/shifts"])(
      "does not remember ?eventId= on %s, on the cookie-session path either",
      async (path) => {
        mockGetSession.mockResolvedValue({ data: { session: { access_token: "supabase-token" } }, error: null });
        const res = await middleware(makeRequest(`${path}?eventId=${EVENT_ID}`, "my-camp.playaos.app"));

        expect(forwarded(res, "x-playaos-event-id")).toBe(EVENT_ID);
        expect(res.cookies.get("playaos-event-context")).toBeUndefined();
      },
    );

    it.each<Record<string, string>>([
      { "next-router-prefetch": "1" },
      { purpose: "prefetch" },
      { "sec-purpose": "prefetch" },
    ])("does not remember an admin ?eventId= on a prefetch (%j)", async (headers) => {
      const res = await middleware(
        makeRequest(`/admin/dashboard?eventId=${EVENT_ID}`, "my-camp.playaos.app", bearer(headers)),
      );

      expect(forwarded(res, "x-playaos-event-id")).toBe(EVENT_ID);
      expect(res.cookies.get("playaos-event-context")).toBeUndefined();
    });

    it.each<[string, Record<string, string>, number]>([
      ["the logged-out redirect", {}, 307],
      ["the RSC 401", { rsc: "1" }, 401],
    ])("does not remember an admin ?eventId= on %s", async (_label, headers, status) => {
      mockVerifySupabaseJwt.mockResolvedValue({ ok: false, reason: "invalid_signature" });
      const res = await middleware(makeRequest(`/admin/dashboard?eventId=${EVENT_ID}`, "my-camp.playaos.app", headers));

      expect(res.status).toBe(status);
      expect(res.cookies.get("playaos-event-context")).toBeUndefined();
    });
  });

  it.each<Record<string, string>>([{}, { rsc: "1" }])(
    "routes old account settings outside persistent member gates (%j)",
    async (requestHeaders) => {
      mockValidSupabaseClaims();
      mockGetSession.mockResolvedValue({ data: { session: { access_token: "supabase-token" } }, error: null });
      const result = await middleware(makeRequest("/member/settings/account", "my-camp.playaos.app", requestHeaders));
      expect(result.status).toBe(307);
      expect(result.headers.get("location")).toBe("https://my-camp.playaos.app/account/settings");
    },
  );

  it("preserves account-link callback query parameters on the settings compatibility redirect", async () => {
    mockValidSupabaseClaims();
    mockGetSession.mockResolvedValue({ data: { session: { access_token: "supabase-token" } }, error: null });
    const result = await middleware(makeRequest("/member/settings/account?code=callback-code", "my-camp.playaos.app"));
    expect(result.headers.get("location")).toBe("https://my-camp.playaos.app/account/settings?code=callback-code");
  });

  it("keeps a link's selection on the settings compatibility redirect, which carries the whole query", async () => {
    mockValidSupabaseClaims();
    mockGetSession.mockResolvedValue({ data: { session: { access_token: "supabase-token" } }, error: null });
    const result = await middleware(makeRequest("/member/settings/account?year=2026", "my-camp.playaos.app"));
    expect(result.headers.get("location")).toBe("https://my-camp.playaos.app/account/settings?year=2026");
  });

  it("allows protected routes with a verified Supabase cookie session", async () => {
    mockValidSupabaseClaims();
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: "supabase-token" } },
      error: null,
    });
    const req = makeRequest("/member/dashboard", "my-camp.playaos.app");

    const res = await middleware(req);

    expect(mockVerifySupabaseJwt).toHaveBeenCalledWith("supabase-token");
    expect(res.headers.get("x-middleware-request-x-playaos-auth-provider")).toBe("supabase");
    expect(res.headers.get("x-middleware-request-x-playaos-profile-id")).toBe("00000000-0000-4000-8000-000000000003");
  });

  it("authenticates a verified session that has no org claims, without redirecting (PLA-647)", async () => {
    // Direct (session-mode) login: JWT verifies (valid sub) but carries no
    // org_id/profile_id claims. Middleware must authenticate on the verified
    // identity — demanding org claims here was the redirect-loop cause.
    mockVerifySupabaseJwt.mockResolvedValue({
      ok: true,
      claims: {
        sub: "00000000-0000-4000-8000-000000000001",
        aud: "authenticated",
        iss: "https://project.supabase.co/auth/v1",
        exp: 1,
        iat: 1,
        role: "authenticated",
      },
    });
    mockSupabaseClaimsToOrgContext.mockReturnValue({ ok: false, reason: "missing_org_claims" });
    mockGetSession.mockResolvedValue({ data: { session: { access_token: "supabase-token" } }, error: null });
    const req = makeRequest("/member/dashboard", "my-camp.playaos.app");

    const res = await middleware(req);

    expect(res.status).not.toBe(307);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-request-x-playaos-auth-provider")).toBe("supabase");
    expect(res.headers.get("x-middleware-request-x-playaos-supabase-user-id")).toBe(
      "00000000-0000-4000-8000-000000000001",
    );
    // No org claims → no org/profile fast-path headers; resolved downstream from host.
    expect(res.headers.get("x-middleware-request-x-playaos-org-id")).toBeNull();
  });

  it("redirects protected routes when Supabase session verification fails", async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: "supabase-token" } },
      error: null,
    });
    const req = makeRequest("/api/member/whoami", "my-camp.playaos.app");

    const res = await middleware(req);

    expect(mockVerifySupabaseJwt).toHaveBeenCalledWith("supabase-token");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login");
  });

  it("refreshes an expired access token on a document navigation and authenticates (PLA-773)", async () => {
    // Logged-in user whose access token has lapsed but whose refresh token is
    // still valid. The local cookie session decodes to nothing usable (fast-path
    // miss), so the slow path calls getUser() — which rotates the token and
    // commits new cookies — then re-reads the now-valid session.
    mockValidSupabaseClaims();
    mockGetSession
      .mockResolvedValueOnce({ data: { session: null }, error: null })
      .mockResolvedValueOnce({ data: { session: { access_token: "supabase-token" } }, error: null });
    mockGetUser.mockResolvedValue({
      data: { user: { id: "00000000-0000-4000-8000-000000000001" } },
      error: null,
    });
    const req = makeRequest("/member/dashboard", "my-camp.playaos.app", { "sec-fetch-dest": "document" });

    const res = await middleware(req);

    expect(mockGetUser).toHaveBeenCalledTimes(1);
    expect(res.status).not.toBe(307);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-request-x-playaos-auth-provider")).toBe("supabase");
    expect(res.headers.get("x-middleware-request-x-playaos-supabase-user-id")).toBe(
      "00000000-0000-4000-8000-000000000001",
    );
  });

  it("never refreshes on an RSC request — returns 401 without calling getUser (refresh-token race guard)", async () => {
    // Parallel RSC prefetches must not each spend the single-use refresh token.
    // An expired RSC request stays on the bare-401 mitigation; the real refresh
    // happens once on the full-page navigation the dropped prefetch falls back to.
    const req = makeRequest("/admin/accounts", "my-camp.playaos.app", { rsc: "1" });

    const res = await middleware(req);

    expect(res.status).toBe(401);
    expect(res.headers.get("location")).toBeNull();
    expect(mockGetUser).not.toHaveBeenCalled();
  });

  it("redirects to /login when the refresh yields no user (expired refresh token)", async () => {
    // Fast-path miss + getUser() returns no user (refresh token also expired) →
    // genuinely signed out, so a document navigation redirects to login.
    const req = makeRequest("/member/dashboard", "my-camp.playaos.app", { "sec-fetch-dest": "document" });

    const res = await middleware(req);

    expect(mockGetUser).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login");
  });

  it("never refreshes on a non-document request — parallel /api race guard (PLA-773)", async () => {
    // A parallel /api fetch (or any sub-resource request) with an expired access
    // token must not call getUser(): concurrent refreshes race Supabase's
    // single-use refresh token and can sign the user out. The refresh is deferred
    // to the top-level document navigation, which carries Sec-Fetch-Dest: document.
    const req = makeRequest("/api/member/whoami", "my-camp.playaos.app", { "sec-fetch-dest": "empty" });

    const res = await middleware(req);

    expect(mockGetUser).not.toHaveBeenCalled();
    expect(res.status).toBe(307);
  });

  it("does not verify non-Supabase bearer tokens before checking the cookie session", async () => {
    mockValidSupabaseClaims();
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: "supabase-token" } },
      error: null,
    });
    const req = makeRequest("/api/member/whoami", "my-camp.playaos.app", {
      authorization: "Bearer non-supabase-token",
    });

    const res = await middleware(req);

    expect(mockVerifySupabaseJwt).toHaveBeenCalledTimes(1);
    expect(mockVerifySupabaseJwt).toHaveBeenCalledWith("supabase-token");
    expect(res.headers.get("x-middleware-request-x-playaos-auth-provider")).toBe("supabase");
  });

  it("sets x-org-host to the full org hostname", async () => {
    mockValidSupabaseClaims();
    const req = makeRequest("/admin/dashboard", "my-camp.playaos.app", { authorization: "Bearer supabase-token" });
    const res = await middleware(req);
    expect(res.headers.get("x-middleware-request-x-org-host")).toBe(req.headers.get("host"));
  });

  it("normalizes localhost dev to a full org hostname", async () => {
    mockValidSupabaseClaims();
    const req = makeRequest("/admin/dashboard", "localhost", { authorization: "Bearer supabase-token" });
    const res = await middleware(req);
    expect(res.headers.get("x-middleware-request-x-org-host")).toBe(
      `${process.env.DEV_ORG_SLUG ?? "dev"}.${process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app"}`,
    );
  });

  it("clears spoofed internal auth headers before forwarding verified context", async () => {
    mockValidSupabaseClaims();
    const req = makeRequest("/member/dashboard", "my-camp.playaos.app", {
      authorization: "Bearer supabase-token",
      "x-playaos-auth-provider": "supabase",
      "x-playaos-org-id": "spoofed-org",
      "x-playaos-profile-id": "spoofed-profile",
      "x-playaos-supabase-user-id": "spoofed-user",
    });

    const res = await middleware(req);

    expect(res.headers.get("x-middleware-request-x-playaos-org-id")).toBe("00000000-0000-4000-8000-000000000002");
    expect(res.headers.get("x-middleware-request-x-playaos-profile-id")).toBe("00000000-0000-4000-8000-000000000003");
  });

  it("redirects platform routes to the admin dashboard", async () => {
    const req = makeRequest("/dashboard", "my-camp.playaos.app");
    const res = await middleware(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/admin/dashboard");
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  // --- Sentry uptime-probe contract (PLAYA-OS-13) --------------------------
  // The playa-os uptime monitors (org feeling-mindful) poll a camp host on
  // UPTIME_PROBE_PATH every 60s with a 10s timeout. Before this, the camp
  // monitor polled "/" — an authenticated route that answers with a 3-hop
  // cross-app redirect chain (middleware -> /login -> auth app /c/<slug>/login,
  // which reads org branding from Postgres). Under Supavisor pooler exhaustion
  // (PLA-1158: 15s checkout waits) that chain could not answer inside 10s, so
  // Sentry reported "Downtime detected" for a camp that was merely slow.
  const UPTIME_PROBE_PATH = "/api/health";

  it("serves the uptime probe path without any Supabase auth or DB round-trip", async () => {
    const req = makeRequest(UPTIME_PROBE_PATH, "brc-pickleball-club.playaos.app");
    const res = await middleware(req);

    // No session lookup and no refresh call: the probe must never touch the
    // Auth server or the database, or a pooler stall reads as camp downtime.
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(mockGetUser).not.toHaveBeenCalled();
    expect(res.status).not.toBe(307);
    expect(res.headers.get("location")).toBeNull();
    // Still forwards the org host, so the probe exercises subdomain resolution.
    expect(res.headers.get("x-middleware-request-x-org-host")).toBe("brc-pickleball-club.playaos.app");
  });

  it("lets a signed-out browser log batch reach the Axiom proxy without a session lookup (ADR-137)", async () => {
    const res = await middleware(makeRequest("/api/axiom", "brc-pickleball-club.playaos.app", {}, "POST"));

    expect(mockGetSession).not.toHaveBeenCalled();
    expect(mockGetUser).not.toHaveBeenCalled();
    expect(res.status).not.toBe(307);
    expect(res.headers.get("location")).toBeNull();
  });

  it("redirects the portal root to /login for an unauthenticated probe (the chain the uptime check must not follow)", async () => {
    const req = makeRequest("/", "brc-pickleball-club.playaos.app");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login");
    expect(res.headers.get("location")).toContain("redirect=%2F");
  });
});

describe("portal middleware matcher (PORTAL-01)", () => {
  const matcherSource = async () => {
    const { config } = await import("./middleware");
    return new RegExp(`^${config.matcher[0]}$`);
  };

  it.each([
    "/admin/members/x.png",
    "/member/directory/x.svg",
    "/admin/documents/a.txt",
    "/apply/x.xml",
    "/foo/favicon.ico",
  ])("runs the middleware on dotted dynamic path %s", async (path) => {
    expect((await matcherSource()).test(path)).toBe(true);
  });

  it.each([
    "/_next/static/chunks/a.js",
    "/_next/image",
    "/favicon.ico",
    "/manifest.webmanifest",
    "/robots.txt",
    "/sitemap.xml",
    "/icon-192.png",
    "/logo-nav.webp",
  ])("skips static asset %s", async (path) => {
    expect((await matcherSource()).test(path)).toBe(false);
  });
});
