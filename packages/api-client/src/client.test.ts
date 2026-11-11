import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "./client.js";
import { ApiClientError } from "./error.js";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

describe("PlayaOSClient", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("strips trailing slash from baseUrl", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    const c = createClient({ baseUrl: "https://camp.example/", apiKey: "pk_live_x" });
    await c.members.list();
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      "https://camp.example/api/v1/members",
      expect.objectContaining({
        headers: { Authorization: "Bearer pk_live_x" },
      }),
    );
  });

  it("omits false and undefined query params", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await c.shifts.list({ year: 2024, eventId: undefined, publishedOnly: false, fromDate: undefined });
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe("https://x/api/v1/shifts?year=2024");
  });

  it("includes boolean true as string in query", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await c.shifts.list({ publishedOnly: true });
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toContain("publishedOnly=true");
  });

  it("propagates AbortSignal", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }));
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    const ctrl = new AbortController();
    await c.org.get({ signal: ctrl.signal });
    expect(vi.mocked(fetch).mock.calls[0]?.[1]).toMatchObject({ signal: ctrl.signal });
  });

  it("throws ApiClientError on failed request", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "bad", code: "E" }), { status: 403, statusText: "Forbidden" }),
    );
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await expect(c.org.get()).rejects.toMatchObject({ name: "ApiClientError", status: 403 });
  });

  it("schedule methods reject with a resolved ApiClientError, not the parseError promise", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "gone", code: "NOT_FOUND" }), { status: 404, statusText: "Not Found" }),
    );
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await expect(c.schedule.getSlots("tok")).rejects.toBeInstanceOf(ApiClientError);
  });

  it("dues.list sends query params", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await c.dues.list({ userId: "u-1", year: 2026 });
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe("https://x/api/v1/dues?userId=u-1&year=2026");
  });

  it("members.directory sends safe-mode filters and the verified member token", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [], total: 0, nextCursor: null }), { status: 200 }),
    );
    const client = createClient({ baseUrl: "https://x", apiKey: "pk" }).withMember("member-token");
    await client.members.directory({
      q: "Sparkle",
      id: "m1",
      homeCity: "New_",
      shelterId: "s1",
      shiftTypeId: "t1",
      attending: "false",
      limit: 1,
      offset: 10,
    });
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    const params = new URL(String(url)).searchParams;
    expect(params.get("directory")).toBe("true");
    expect(params.get("q")).toBe("Sparkle");
    expect(params.get("homeCity")).toBe("New_");
    expect(params.get("id")).toBe("m1");
    expect(params.get("shelterId")).toBe("s1");
    expect(params.get("shiftTypeId")).toBe("t1");
    expect(params.get("offset")).toBe("10");
    expect(new Headers(init?.headers).get("X-PlayaOS-Member-Token")).toBe("member-token");
  });

  it("members.list sends role and status filters", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await c.members.list({ role: "admin", status: "active" });
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toContain("role=admin");
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toContain("status=active");
  });

  it("applications.list sends filters", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await c.applications.list({ status: "approved", year: 2025 });
    const url = vi.mocked(fetch).mock.calls[0]?.[0] as string;
    expect(url).toContain("status=approved");
    expect(url).toContain("year=2025");
  });

  it("members.get", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ id: "1" }), { status: 200 }));
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await c.members.get("a/b");
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toContain(encodeURIComponent("a/b"));
  });

  it("payments.list GETs the ledger (PLA-1115)", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await c.payments.list({ type: "payment", limit: 10 });
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe("https://x/api/v1/payments?type=payment&limit=10");
  });

  it("accounts.list / contacts.list / notifications.list (PLA-1114/1115)", async () => {
    vi.mocked(fetch).mockImplementation(() => Promise.resolve(new Response(JSON.stringify([]), { status: 200 })));
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await c.accounts.list({ limit: 5 });
    await c.contacts.list({ search: "dusty" });
    await c.notifications.list({ category: "shift" });
    const urls = vi.mocked(fetch).mock.calls.map((call) => call[0] as string);
    expect(urls).toContain("https://x/api/v1/accounts?limit=5");
    expect(urls.some((u) => u.includes("/contacts?search=dusty"))).toBe(true);
    expect(urls.some((u) => u.includes("/notifications?category=shift"))).toBe(true);
  });

  it("documents / shelters / bikes list+get (PLA-1116/1117)", async () => {
    vi.mocked(fetch).mockImplementation(() => Promise.resolve(new Response(JSON.stringify({}), { status: 200 })));
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await c.documents.list({ year: 2026 });
    await c.documents.get("d1");
    await c.shelters.list({ year: 2026 });
    await c.shelters.get("s1");
    await c.bikes.list();
    await c.bikes.get("b1");
    await c.bikes.cancelRental("r1");
    const urls = vi.mocked(fetch).mock.calls.map((call) => call[0] as string);
    expect(urls).toContain("https://x/api/v1/documents?year=2026");
    expect(urls).toContain("https://x/api/v1/documents/d1");
    expect(urls).toContain("https://x/api/v1/shelters?year=2026");
    expect(urls).toContain("https://x/api/v1/shelters/s1");
    expect(urls).toContain("https://x/api/v1/bikes");
    expect(urls).toContain("https://x/api/v1/bikes/b1");
    expect(urls).toContain("https://x/api/v1/members/bikes/r1");
    expect(vi.mocked(fetch).mock.calls.at(-1)?.[1]).toMatchObject({ method: "DELETE" });
  });

  it("requests the admin shelter projection with year and cursor", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ data: [], nextCursor: null }), { status: 200 }));
    const client = createClient({ baseUrl: "https://x", apiKey: "pk", memberToken: "member-jwt" });

    await client.shelters.adminList({ year: 2026, limit: 100, cursor: "next" });

    expect(vi.mocked(fetch).mock.calls.at(-1)?.[0]).toBe(
      "https://x/api/v1/shelters/admin?year=2026&limit=100&cursor=next",
    );
  });

  it("bikes admin reads include camp year for rentals", async () => {
    vi.mocked(fetch).mockImplementation(() => Promise.resolve(new Response(JSON.stringify([]), { status: 200 })));
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await c.bikes.adminInventory();
    await c.bikes.adminTypes();
    await c.bikes.adminRentals({ year: 2026 });
    const urls = vi.mocked(fetch).mock.calls.map((call) => call[0] as string);
    expect(urls).toContain("https://x/api/v1/admin/bikes/inventory");
    expect(urls).toContain("https://x/api/v1/admin/bikes/types");
    expect(urls).toContain("https://x/api/v1/admin/bikes/rentals?year=2026");
  });

  it("tags.list and groups list/get/create (PLA-1113)", async () => {
    vi.mocked(fetch).mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ id: "g1" }), { status: 200 })),
    );
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await c.tags.list();
    await c.withMember("member-jwt").tags.assignments();
    await c.groups.list();
    await c.groups.get("g1");
    await c.groups.create({ name: "Kitchen", leaderProfileId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" });
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe("https://x/api/v1/tags");
    expect(vi.mocked(fetch).mock.calls[1]?.[0]).toBe("https://x/api/v1/tags/assignments");
    expect(vi.mocked(fetch).mock.calls[1]?.[1]).toMatchObject({
      headers: expect.objectContaining({ "X-PlayaOS-Member-Token": "member-jwt" }),
    });
    expect(vi.mocked(fetch).mock.calls[2]?.[0]).toBe("https://x/api/v1/groups");
    expect(vi.mocked(fetch).mock.calls[3]?.[0]).toBe("https://x/api/v1/groups/g1");
    expect(vi.mocked(fetch).mock.calls[4]?.[0]).toBe("https://x/api/v1/groups");
    expect(vi.mocked(fetch).mock.calls[4]?.[1]).toMatchObject({ method: "POST" });
  });

  it("payments.page POSTs body", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ url: "https://pay" }), { status: 200 }));
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await c.payments.page("m1", "d1");
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      "https://x/api/v1/payments/page",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ memberId: "m1", duesCollectionId: "d1" }),
      }),
    );
  });

  describe("member token (PLA-1195)", () => {
    it("sends X-PlayaOS-Member-Token alongside the org key when configured", async () => {
      vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }));
      const c = createClient({ baseUrl: "https://x", apiKey: "pk_live_x", memberToken: "member-jwt" });
      await c.dues.list();
      expect(vi.mocked(fetch)).toHaveBeenCalledWith(
        "https://x/api/v1/dues",
        expect.objectContaining({
          headers: { Authorization: "Bearer pk_live_x", "X-PlayaOS-Member-Token": "member-jwt" },
        }),
      );
    });

    it("withMember derives a per-member client without touching the shared one", async () => {
      // A Response body is single-use, so hand each call its own.
      vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({}), { status: 200 }));
      const shared = createClient({ baseUrl: "https://x/", apiKey: "pk_live_x" });
      const mine = shared.withMember("member-jwt");

      await mine.payments.page("44444444-4444-4444-8444-444444444444");
      expect(vi.mocked(fetch).mock.calls[0]?.[1]).toMatchObject({
        method: "POST",
        headers: {
          Authorization: "Bearer pk_live_x",
          "X-PlayaOS-Member-Token": "member-jwt",
          "Content-Type": "application/json",
        },
      });

      await shared.org.get();
      // Exact headers object: the shared client must not have picked up the token.
      expect(vi.mocked(fetch).mock.calls[1]?.[1]).toEqual(
        expect.objectContaining({ headers: { Authorization: "Bearer pk_live_x" } }),
      );
    });

    it("does not send the member token on embed (camp key) routes", async () => {
      vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ items: [] }), { status: 200 }));
      const c = createClient({ baseUrl: "https://x", apiKey: "pk_live_x", memberToken: "member-jwt" });
      await c.commitments.list();
      expect(vi.mocked(fetch).mock.calls[0]?.[1]).toEqual(
        expect.objectContaining({ headers: { "X-Camp-Key": "pk_live_x" } }),
      );
    });

    it("payments.page omits memberId from the body when not given (server defaults to the acting member)", async () => {
      vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }));
      const c = createClient({ baseUrl: "https://x", apiKey: "pk", memberToken: "member-jwt" });
      await c.payments.page();
      expect(vi.mocked(fetch).mock.calls[0]?.[1]).toEqual(expect.objectContaining({ body: "{}" }));
    });

    it("notifications.list forwards recipientId", async () => {
      vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
      const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
      await c.notifications.list({ recipientId: "44444444-4444-4444-8444-444444444444" });
      expect(vi.mocked(fetch).mock.calls[0]?.[0]).toContain("recipientId=44444444-4444-4444-8444-444444444444");
    });
  });

  it("PlayaOSClient is constructable via new", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    const { PlayaOSClient } = await import("./client.js");
    const c = new PlayaOSClient({ baseUrl: "https://y", apiKey: "pk" });
    await c.applications.list();
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toContain("/applications");
  });

  it("rejects with ApiClientError on failed POST", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "x" }), { status: 500, statusText: "Err" }),
    );
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await expect(c.payments.page("m1")).rejects.toBeInstanceOf(ApiClientError);
  });

  describe("applications.create (embed)", () => {
    it("round trips opt-in submission receipts without changing dispatch or exposing a lookup by email", async () => {
      const receipt = { applicationId: "app-accepted", status: "pending", year: 2030, replayed: true };
      vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify(receipt), { status: 200 }));
      const client = createClient({ baseUrl: "https://x", apiKey: "pk_live_test" });
      const payload = {
        first_name: "Cher",
        last_name: "",
        email: "cher@example.com",
        submission_id: "e64fc29c-b2f2-4a71-a290-ef0761ebc409",
        custom_fields: { brc: { version: 1, name: "Cher" } },
      };
      expect(await client.applications.create(payload)).toEqual(receipt);
      const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
      expect(url).toBe("https://x/api/embed/v1/applications?camp_key=pk_live_test");
      expect(JSON.parse(init.body as string)).toEqual(payload);
    });

    const samplePayload = {
      acknowledged_expectations: true as const,
      first_name: "Alice",
      last_name: "Smith",
      email: "alice@example.com",
      phone: "5551234567",
      birthday: "1990-01-01",
      hometown: "Reno",
      how_heard: "friend",
      burning_man_before: "no" as const,
      shelter_type: "shiftpod_tent" as const,
      ticket_status: "have_ticket" as const,
      build_available: false,
      strike_available: false,
      about_yourself: "I am writing more than fifty characters about myself for this test.",
      agrees_to_principles: true as const,
    };

    it("defaults embed requests to baseUrl when embedBaseUrl is omitted", async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ applicationId: "app-1", status: "pending" }), { status: 201 }),
      );
      const c = createClient({ baseUrl: "https://x/", apiKey: "pk_live_test" });
      const out = await c.applications.create(samplePayload);
      expect(out).toEqual({ applicationId: "app-1", status: "pending" });
      const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
      expect(url).toBe("https://x/api/embed/v1/applications?camp_key=pk_live_test");
      expect(init.method).toBe("POST");
      expect(init.headers).toEqual({
        "X-Camp-Key": "pk_live_test",
        "Content-Type": "application/json",
      });
      expect(init.body).toBe(JSON.stringify(samplePayload));
    });

    it("uses embedBaseUrl for anonymous embed requests when provided", async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ applicationId: "app-3", status: "pending" }), { status: 201 }),
      );
      const c = createClient({
        baseUrl: "https://api.playaos.app",
        embedBaseUrl: "https://camp.playaos.app/",
        apiKey: "pk_live_test",
      });
      await c.applications.create(samplePayload);
      const [url] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
      expect(url).toBe("https://camp.playaos.app/api/embed/v1/applications?camp_key=pk_live_test");
    });

    it("adds Authorization: Bearer when accessToken is provided", async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ applicationId: "app-2", status: "pending" }), { status: 201 }),
      );
      const c = createClient({ baseUrl: "https://x", apiKey: "pk_live_test" });
      await c.applications.create(samplePayload, { accessToken: "jwt.value.here" });
      const init = (vi.mocked(fetch).mock.calls[0] as [string, RequestInit])[1];
      expect(init.headers).toEqual({
        "X-Camp-Key": "pk_live_test",
        "Content-Type": "application/json",
        Authorization: "Bearer jwt.value.here",
      });
    });

    it("propagates AbortSignal", async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ applicationId: "a", status: "pending" }), { status: 201 }),
      );
      const c = createClient({ baseUrl: "https://x", apiKey: "pk_live_test" });
      const ctrl = new AbortController();
      await c.applications.create(samplePayload, { signal: ctrl.signal });
      const init = (vi.mocked(fetch).mock.calls[0] as [string, RequestInit])[1];
      expect(init.signal).toBe(ctrl.signal);
    });

    it("throws ApiClientError with parsed error body on 4xx", async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "First name is required" }), { status: 400, statusText: "Bad Request" }),
      );
      const c = createClient({ baseUrl: "https://x", apiKey: "pk_live_test" });
      await expect(c.applications.create(samplePayload)).rejects.toMatchObject({
        name: "ApiClientError",
        status: 400,
        message: "First name is required",
      });
    });

    it("throws ApiClientError on 429 rate limit", async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Too many requests" }), { status: 429, statusText: "Too Many Requests" }),
      );
      const c = createClient({ baseUrl: "https://x", apiKey: "pk_live_test" });
      await expect(c.applications.create(samplePayload)).rejects.toMatchObject({
        name: "ApiClientError",
        status: 429,
      });
    });
  });

  describe("admin embed routes", () => {
    it("uses embedBaseUrl for admin embed requests when provided", async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ applicationId: "app-9", status: "approved" }), { status: 200 }),
      );
      const c = createClient({
        baseUrl: "https://api.playaos.app",
        embedBaseUrl: "https://camp.playaos.app",
        apiKey: "pk_live_test",
      });
      await c.admin.applications.transition("app/9", { to: "approved" }, { accessToken: "jwt.admin" });
      const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
      expect(url).toBe("https://camp.playaos.app/api/embed/v1/admin/applications/app%2F9");
      expect(init).toMatchObject({
        method: "PATCH",
        headers: {
          Authorization: "Bearer jwt.admin",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ to: "approved" }),
      });
    });
  });

  describe("waivers.status + signedPdf (embed)", () => {
    it("calls status with X-Camp-Key and applicationId query", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ waiverId: "w1", version: 1, signed: true, signedAt: "x", signatureId: "s1" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const c = createClient({ baseUrl: "https://x/", apiKey: "pk_live_test" });
      const out = await c.waivers.status("org-1", { applicationId: "app-1" });

      expect(out.signed).toBe(true);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://x/api/embed/v1/waivers/org-1/status?applicationId=app-1&camp_key=pk_live_test");
      expect((init.headers as Record<string, string>)["X-Camp-Key"]).toBe("pk_live_test");
    });

    it("forwards eventId as event_id on status, active and commitments.list", async () => {
      const fetchMock = vi.fn().mockImplementation(async () => new Response("{}", { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      const c = createClient({ baseUrl: "https://x/", apiKey: "pk_live_test" });

      await c.waivers.status("org-1", { applicationId: "app-1", eventId: "ev-1" });
      await c.waivers.active("org-1", { eventId: "ev-1" });
      await c.commitments.list({ eventId: "ev-1" });
      await c.commitments.list();

      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
        "https://x/api/embed/v1/waivers/org-1/status?applicationId=app-1&event_id=ev-1&camp_key=pk_live_test",
        "https://x/api/embed/v1/waivers/org-1/active?event_id=ev-1&camp_key=pk_live_test",
        "https://x/api/embed/v1/commitments?event_id=ev-1&camp_key=pk_live_test",
        "https://x/api/embed/v1/commitments?camp_key=pk_live_test",
      ]);
    });

    it("calls signedPdf with the signatureId in the path and Bearer when given", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ url: "https://signed/url" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const c = createClient({ baseUrl: "https://x/", apiKey: "pk_live_test" });
      const out = await c.waivers.signedPdf("org-1", "sig-1", { accessToken: "jwt-1" });

      expect(out.url).toBe("https://signed/url");
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://x/api/embed/v1/waivers/org-1/signatures/sig-1/pdf?camp_key=pk_live_test");
      expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt-1");
    });

    it("sends the signingToken as X-Signing-Token, never in the URL (playa-0i3qp.11.75)", async () => {
      const fetchMock = vi.fn().mockImplementation(
        async () =>
          new Response(JSON.stringify({ url: "https://signed/url" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const c = createClient({ baseUrl: "https://x/", apiKey: "pk_live_test" });
      await c.waivers.status("org-1", { applicationId: "app-1", signingToken: "tok-1" });
      await c.waivers.signedPdf("org-1", "sig-1", { applicationId: "app-1", signingToken: "tok-1" });

      expect(fetchMock).toHaveBeenCalledTimes(2);
      for (const [url, init] of fetchMock.mock.calls) {
        expect((init.headers as Record<string, string>)["X-Signing-Token"]).toBe("tok-1");
        expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
        expect(url).not.toContain("tok-1");
      }
    });
  });
});

describe("client.waivers.active", () => {
  it("GETs /api/embed/v1/waivers/{orgId}/active with X-Camp-Key", async () => {
    const waiver = {
      id: "doc-1",
      version: 2,
      name: "2026 Camp Waiver",
      year: 2026,
      content: { title: "2026 Camp Waiver", sections: [{ id: "s1", heading: "H", body: "B", required: true }] },
    };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify(waiver), { status: 200, headers: { "content-type": "application/json" } }),
      );
    const client = createClient({ baseUrl: "https://test.playaos.app", apiKey: "pk_live_abc" });

    const result = await client.waivers.active("org-1");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://test.playaos.app/api/embed/v1/waivers/org-1/active?camp_key=pk_live_abc",
      expect.objectContaining({ headers: expect.objectContaining({ "X-Camp-Key": "pk_live_abc" }) }),
    );
    expect(result).toEqual(waiver);
  });

  it("throws ApiClientError on 404 (no active waiver)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "No active waiver" }), { status: 404 }),
    );
    const client = createClient({ baseUrl: "https://test.playaos.app", apiKey: "pk_live_abc" });
    await expect(client.waivers.active("org-1")).rejects.toThrow(ApiClientError);
    await expect(client.waivers.active("org-1")).rejects.toMatchObject({ status: 404 });
  });
});

describe("client.waivers.sign", () => {
  const PAYLOAD = {
    waiverId: "doc-1",
    applicationId: "app-1",
    signerName: "Ada Lovelace",
    signatureImageData: "data:image/png;base64,aGVsbG8=",
  };

  it("POSTs /api/embed/v1/waivers/sign with X-Camp-Key, returns { signatureId }", async () => {
    const response = { signatureId: "sig-1" };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify(response), { status: 201, headers: { "content-type": "application/json" } }),
      );
    const client = createClient({ baseUrl: "https://test.playaos.app", apiKey: "pk_live_abc" });

    const result = await client.waivers.sign(PAYLOAD);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://test.playaos.app/api/embed/v1/waivers/sign?camp_key=pk_live_abc",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify(PAYLOAD),
        headers: expect.objectContaining({
          "X-Camp-Key": "pk_live_abc",
          "Content-Type": "application/json",
        }),
      }),
    );
    expect(result).toEqual(response);
  });

  it("forwards Bearer accessToken when provided", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ signatureId: "sig-2" }), { status: 201 }),
    );
    const client = createClient({ baseUrl: "https://test.playaos.app", apiKey: "pk_live_abc" });

    await client.waivers.sign(PAYLOAD, { accessToken: "jwt.value" });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      "https://test.playaos.app/api/embed/v1/waivers/sign?camp_key=pk_live_abc",
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer jwt.value" }),
      }),
    );
  });

  it("sends the submit's signingToken in the body for an anonymous sign (playa-0i3qp.11.74)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ signatureId: "sig-3" }), { status: 201 }),
    );
    const client = createClient({ baseUrl: "https://test.playaos.app", apiKey: "pk_live_abc" });

    await client.waivers.sign(PAYLOAD, { signingToken: "tok.sig" });

    const init = vi.mocked(globalThis.fetch).mock.calls.at(-1)?.[1] as RequestInit;
    expect(JSON.parse(init.body as string)).toEqual({ ...PAYLOAD, signingToken: "tok.sig" });
    expect(init.headers).not.toHaveProperty("Authorization");
  });
});

describe("admin.applications annotations", () => {
  it("getAnnotations GETs with Bearer", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ notes: [], tags: [], scores: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });
    await c.admin.applications.getAnnotations("app-1", { accessToken: "jwt" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/embed/v1/admin/applications/app-1/annotations");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt");
    expect(init.method ?? "GET").toBe("GET");
  });

  it("addNote POSTs the body", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ id: "n1" }), { status: 201, headers: { "Content-Type": "application/json" } }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });
    await c.admin.applications.addNote("app-1", { body: "hi" }, { accessToken: "jwt" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/embed/v1/admin/applications/app-1/notes");
    expect(init.method).toBe("POST");
  });

  it("setScore PUTs the value", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ adminId: "a", value: 4 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });
    await c.admin.applications.setScore("app-1", { value: 4 }, { accessToken: "jwt" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/embed/v1/admin/applications/app-1/scores");
    expect(init.method).toBe("PUT");
  });
});

describe("members.selfUpdate (PLA-700)", () => {
  it("PUTs with camp-key + Bearer", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ profileId: "p1" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });
    await c.members.selfUpdate({ bio: "hello" }, { accessToken: "jwt" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/embed/v1/members/self?camp_key=pk");
    expect(init.method).toBe("PUT");
    expect((init.headers as Record<string, string>)["X-Camp-Key"]).toBe("pk");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt");
    expect(JSON.parse(init.body as string)).toEqual({ bio: "hello" });
  });
});

describe("members.shifts (PLA-705)", () => {
  // Regression guard for PLA-1199: signup shipped calling putEmbed against a
  // route registered only for POST, so every SDK signup 404'd. Nothing here
  // exercised it, which is why it survived to a coverage audit.
  it("POSTs signup with camp-key + Bearer", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ signupId: "s1", waitlisted: false }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });
    await c.members.shifts.signup({ shiftId: "sh1", role: "lead" }, { accessToken: "jwt" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/embed/v1/shifts/signup?camp_key=pk");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["X-Camp-Key"]).toBe("pk");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt");
    expect(JSON.parse(init.body as string)).toEqual({ shiftId: "sh1", role: "lead" });
  });

  it("DELETEs a signup by id", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ canceled: true, promotedSignupId: null }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });
    await c.members.shifts.cancel("sg-1", { accessToken: "jwt" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/embed/v1/shifts/signups/sg-1?camp_key=pk");
    expect(init.method).toBe("DELETE");
  });
});

describe("admin.applications.history (deprecated compat, PLA-1199)", () => {
  it("delegates to the canonical v1 audit endpoint with the org key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: "al-1",
              applicationId: "app-1",
              actorUserId: "u-1",
              action: "status_changed",
              details: { to: "approved" },
              createdAt: "2026-09-11T00:00:00Z",
            },
          ],
          nextCursor: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });
    const res = await c.admin.applications.history("app-1", { accessToken: "jwt.admin" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/v1/audit/application-logs?applicationId=app-1&limit=100");
    // The v1 request() helper issues GETs without an explicit method — same as
    // every other v1 read in this client.
    expect(init.method ?? "GET").toBe("GET");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer pk");
    expect(res.events).toHaveLength(1);
    expect(res.events[0]).toMatchObject({
      id: "al-1",
      applicationId: "app-1",
      actorId: "u-1",
      type: "status_change",
      timestamp: "2026-09-11T00:00:00Z",
      metadata: { to: "approved" },
    });
  });

  // PLA-1199 review: the v1 endpoint caps `limit` at 100 and is cursor-paginated.
  // Returning only the first page silently truncates the timeline of any
  // application with more than 100 audit rows.
  it("follows nextCursor so a >100-row timeline is not truncated", async () => {
    const row = (id: string) => ({
      id,
      applicationId: "app-1",
      actorUserId: null,
      action: "note_added",
      details: null,
      createdAt: "2026-09-11T00:00:00Z",
    });
    const page = (data: unknown[], nextCursor: string | null) =>
      new Response(JSON.stringify({ data, nextCursor }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(page([row("a")], "cur-2"))
      .mockResolvedValueOnce(page([row("b")], "cur-3"))
      .mockResolvedValueOnce(page([row("c")], null));
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });
    const res = await c.admin.applications.history("app-1", { accessToken: "jwt.admin" });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1][0]).toContain("cursor=cur-2");
    expect(fetchMock.mock.calls[2][0]).toContain("cursor=cur-3");
    expect(res.events.map((e) => e.id)).toEqual(["a", "b", "c"]);
  });

  // The cast in history() would otherwise let a server action escape the
  // declared union without any compile-time complaint.
  //
  // Both sides are read from source rather than hand-copied: a hand-written
  // expected list drifts silently the moment someone adds a server action, which
  // is the exact failure this is meant to catch. `@playaos/api-client` is
  // publishable and `@playa-os/portal-data` is internal, so it cannot import the
  // contract — it reads it, the way `routes/embed/__tests__/wiring.test.ts` reads
  // the router sources.
  it("declares every server-side audit action in ApplicationEvent['type']", () => {
    const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");

    const serverBlock = read("../../portal-data/src/contracts/application-audit-actions.ts").match(
      /APPLICATION_AUDIT_ACTIONS\s*=\s*\[([\s\S]*?)\]\s*as const/,
    )?.[1];
    const unionBlock = read("./types.ts").match(/export interface ApplicationEvent \{[\s\S]*?\btype:([\s\S]*?);/)?.[1];

    expect(serverBlock, "APPLICATION_AUDIT_ACTIONS not found — did the contract move?").toBeTruthy();
    expect(unionBlock, "ApplicationEvent['type'] not found — did the interface change shape?").toBeTruthy();

    const literals = (block: string) => [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    const union = new Set(literals(unionBlock ?? ""));

    // The server's `status_changed` is surfaced as `status_change`; every other
    // action passes through history()'s mapper unchanged.
    const missing = literals(serverBlock ?? "")
      .map((a) => (a === "status_changed" ? "status_change" : a))
      .filter((a) => !union.has(a));

    expect(missing, "server audit actions absent from ApplicationEvent['type']").toEqual([]);

    // Sanity-check the parse itself, so a regex that silently matches nothing
    // cannot make this assertion vacuous.
    expect(literals(serverBlock ?? "").length).toBeGreaterThan(10);
    expect(union.has("status_change")).toBe(true);
  });
});

describe("packing (PLA-1197)", () => {
  it("GETs the admin camp projection for an explicit year", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ categories: [], items: [], year: 2025 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "jwt" });
    await c.packing.campItems.list({ year: 2025 });

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/packing/camp-items?year=2025");
  });

  it("routes camp-layer mutations through v1 with member token", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "jwt" });
    await c.packing.campItems.createCategory({ name: "Water" });
    await c.packing.campItems.updateCategory("cat-1", { name: "Water" });
    await c.packing.campItems.removeCategory("cat-1");
    await c.packing.campItems.remove("shelter/setup/rebar-caps");

    expect(fetchMock.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
      ["https://x/api/v1/packing/camp-categories", "POST"],
      ["https://x/api/v1/packing/camp-categories/cat-1", "PATCH"],
      ["https://x/api/v1/packing/camp-categories/cat-1", "DELETE"],
      ["https://x/api/v1/packing/camp-items", "DELETE"],
    ]);
    expect(JSON.parse(fetchMock.mock.calls[3][1].body as string)).toEqual({ slug: "shelter/setup/rebar-caps" });
  });

  it("GETs the resolved list with the member token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ items: [], year: 2026 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "jwt" });
    await c.packing.list({ year: 2026 });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/v1/packing?year=2026");
    expect((init.headers as Record<string, string>)["X-PlayaOS-Member-Token"]).toBe("jwt");
  });

  it("PUTs the status with the slug in the body, not the path", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "jwt" });
    await c.packing.setStatus({ slug: "shelter-setup/rebar-caps", status: "packed" });

    const [url, init] = fetchMock.mock.calls[0];
    // A slug carries a `/`. In the path it would read as two segments and 404.
    expect(url).toBe("https://x/api/v1/packing/items/status");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({ slug: "shelter-setup/rebar-caps", status: "packed" });
  });

  it("sends eventId on the event-scoped packing reads and the status write (ADR-132)", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const eventId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "jwt" });
    await c.packing.list({ eventId });
    await c.packing.campItems.list({ eventId });
    await c.packing.setStatus({ slug: "water/jug", status: "packed", eventId });
    await c.bikes.adminInterest({ eventId });

    const urls = fetchMock.mock.calls.map(([url]) => url);
    expect(urls[0]).toBe(`https://x/api/v1/packing?eventId=${eventId}`);
    expect(urls[1]).toBe(`https://x/api/v1/packing/camp-items?eventId=${eventId}`);
    expect(JSON.parse(fetchMock.mock.calls[2][1].body as string)).toEqual({
      slug: "water/jug",
      status: "packed",
      eventId,
    });
    expect(urls[3]).toBe(`https://x/api/v1/admin/bikes/interest?eventId=${eventId}`);
  });

  it("PATCHes and DELETEs personal items by id", async () => {
    // A fresh Response per call: one shared instance has its body consumed by the
    // first .json() and the second call throws "Body has already been read".
    const fetchMock = vi
      .fn()
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "jwt" });
    await c.packing.personalItems.toggle("item-1");
    await c.packing.personalItems.remove("item-1");

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/packing/personal-items/item-1");
    expect(fetchMock.mock.calls[0][1].method).toBe("PATCH");
    expect(fetchMock.mock.calls[1][1].method).toBe("DELETE");
  });
});

describe("bikeRentals (PLA-1180)", () => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("catalog GETs with the delivery mode and the org key alone", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ items: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });
    await c.bikeRentals.catalog({ delivery: "individual_pickup" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/v1/bike-rentals/catalog?delivery=individual_pickup");
    expect(init.method ?? "GET").toBe("GET");
    expect(init.headers).toEqual({ Authorization: "Bearer pk" });
  });

  it("catalog omits delivery when not given (server defaults to camp_delivery)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ items: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await c.bikeRentals.catalog();

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/bike-rentals/catalog");
  });

  it("waiver GETs the agreement", async () => {
    const waiver = { version: "2026-1", text: "Ride safe", checkboxes: ["I agree"] };
    const fetchMock = vi.fn().mockResolvedValue(json(waiver));
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    const out = await c.bikeRentals.waiver();

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/v1/bike-rentals/waiver");
    expect(init.method ?? "GET").toBe("GET");
    expect(out).toEqual(waiver);
  });

  it("reservations GETs with memberId and the member token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ items: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x", apiKey: "pk" }).withMember("member-jwt");
    await c.bikeRentals.reservations({ memberId: "44444444-4444-4444-8444-444444444444" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/v1/bike-rentals/reservations?memberId=44444444-4444-4444-8444-444444444444");
    expect(init.method ?? "GET").toBe("GET");
    expect(init.headers).toEqual({ Authorization: "Bearer pk", "X-PlayaOS-Member-Token": "member-jwt" });
  });

  it("reservations omits memberId when not given (admins get the camp, others themselves)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ items: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x", apiKey: "pk", memberToken: "member-jwt" });
    await c.bikeRentals.reservations();

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/bike-rentals/reservations");
  });

  it("requestReservation POSTs the body with the member token", async () => {
    const payload = {
      model: "Cruiser",
      firstName: "Ada",
      lastName: "Lovelace",
      phone: "555-123-4567",
      billingStreet: "1 Playa Way",
      billingCity: "Reno",
      billingState: "NV",
      billingPostalCode: "89501",
      billingCountry: "US",
      agreementConfirmed: true as const,
    };
    const fetchMock = vi.fn().mockResolvedValue(json({ requestId: "r1", status: "pending" }, 201));
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x", apiKey: "pk" }).withMember("member-jwt");
    const out = await c.bikeRentals.requestReservation(payload);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/v1/bike-rentals/requests");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      Authorization: "Bearer pk",
      "X-PlayaOS-Member-Token": "member-jwt",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(init.body as string)).toEqual(payload);
    expect(out).toEqual({ requestId: "r1", status: "pending" });
  });

  it("requestReservation surfaces a sold-out 409 as ApiClientError", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ error: "That bike is sold out", code: "CONFLICT" }, 409)));

    const c = createClient({ baseUrl: "https://x", apiKey: "pk", memberToken: "member-jwt" });
    await expect(
      c.bikeRentals.requestReservation({
        model: "Cruiser",
        firstName: "Ada",
        lastName: "Lovelace",
        phone: "5551234567",
        billingStreet: "1 Playa Way",
        billingCity: "Reno",
        billingState: "NV",
        billingPostalCode: "89501",
        billingCountry: "US",
        agreementConfirmed: true,
      }),
    ).rejects.toMatchObject({ name: "ApiClientError", status: 409, message: "That bike is sold out" });
  });

  it("interestedNotReserved GETs the unreserved list", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ year: 2026, items: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    const out = await c.bikeRentals.interestedNotReserved();

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/v1/bike-rentals/interested-not-reserved");
    expect(init.method ?? "GET").toBe("GET");
    expect(out).toEqual({ year: 2026, items: [] });
  });

  it("interestedNotReserved sends an event scope", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ year: 2027, eventId: "e-1", items: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await c.bikeRentals.interestedNotReserved({ eventId: "e-1" });

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/bike-rentals/interested-not-reserved?eventId=e-1");
  });
});

describe("admin dual-path withMember (PLA-1203)", () => {
  it("POSTs members.create to /api/v1 with org key + member token (no accessToken)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ profileId: "p1" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" }).withMember("member-jwt");
    await c.admin.members.create({
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ada@example.com",
      role: "member",
      status: "active",
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/v1/members");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      Authorization: "Bearer pk",
      "X-PlayaOS-Member-Token": "member-jwt",
      "Content-Type": "application/json",
    });
  });

  it("GETs scheduling availability on /api/v1 with member token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ windows: [{ dayOfWeek: 1, startTime: "09:00", endTime: "10:00" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const id = "11111111-1111-4111-8111-111111111111";
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" }).withMember("member-jwt");
    const out = await c.admin.scheduling.availability.get(id);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`https://x/api/v1/scheduling/availability/${id}`);
    expect(init.method ?? "GET").toBe("GET");
    expect(init.headers).toEqual({
      Authorization: "Bearer pk",
      "X-PlayaOS-Member-Token": "member-jwt",
    });
    expect(out.windows).toHaveLength(1);
  });

  it("PATCHes members.update on /api/v1 with member token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ profileId: "p1" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const id = "22222222-2222-4222-8222-222222222222";
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" }).withMember("member-jwt");
    await c.admin.members.update(id, { firstName: "Ada" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`https://x/api/v1/members/${id}`);
    expect(init.method).toBe("PATCH");
    expect((init.headers as Record<string, string>)["X-PlayaOS-Member-Token"]).toBe("member-jwt");
  });

  it("maps waitlisted from v1 assign onto members.shifts.signup", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "sg1", shiftId: "sh1", memberId: "m1", waitlisted: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" }).withMember("member-jwt");
    const out = await c.members.shifts.signup({ shiftId: "sh1" }, { accessToken: "unused" });

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/shifts/sh1/assign");
    expect(out).toEqual({ signupId: "sg1", waitlisted: true });
  });
});

describe("admin.applications.getDetail (PLA-1269)", () => {
  it("requires withMember()", () => {
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });
    expect(() => c.admin.applications.getDetail("app-1")).toThrow(/withMember/);
  });

  it("GETs /admin/applications/{id} with the member token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "app-1", tags: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" }).withMember("member-jwt");

    await c.admin.applications.getDetail("app/1");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/v1/admin/applications/app%2F1");
    expect(init.headers).toMatchObject({ Authorization: "Bearer pk", "X-PlayaOS-Member-Token": "member-jwt" });
    expect(init.method ?? "GET").toBe("GET");
  });
});

describe("members preferences (PLA-1262)", () => {
  it("GETs /members/me/preferences", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ emailMarketingOptIn: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });

    const res = await c.members.getPreferences();

    expect(res.emailMarketingOptIn).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/members/me/preferences");
  });

  it("PATCHes /members/me/preferences", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ emailMarketingOptIn: false }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });

    await c.members.updatePreferences({ emailMarketingOptIn: false });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/v1/members/me/preferences");
    expect(init.method).toBe("PATCH");
  });
});

describe("members devices + notifications seen (PLA-1261)", () => {
  it("lists devices", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ devices: [{ id: "d1" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });

    const res = await c.members.listDevices();

    expect(res).toHaveLength(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/members/devices");
  });

  it("registers a device", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "d1", registered: true }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });

    await c.members.registerDevice({ token: "tok", platform: "ios" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/v1/members/devices");
    expect(init.method).toBe("POST");
  });

  it("marks notifications seen", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ seenAt: "2026-09-26T00:00:00.000Z" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });

    const res = await c.notifications.markSeen();

    expect(res.seenAt).toBeDefined();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/v1/notifications/seen");
    expect(init.method).toBe("PUT");
  });
});

describe("members profile photo (PLA-1263)", () => {
  it("creates an upload URL", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ uploadUrl: "u", path: "p", token: "t", key: "k" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });

    const res = await c.members.createPhotoUploadUrl({ contentType: "image/jpeg" });

    expect(res.key).toBe("k");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/v1/members/me/photo/upload-url");
    expect(init.method).toBe("POST");
  });

  it("sets and deletes the photo", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ avatarUrl: "https://cdn/x.jpg" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });

    await c.members.setPhoto({ key: "k" });
    await c.members.deletePhoto();

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/members/me/photo");
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");
    expect(fetchMock.mock.calls[1][0]).toBe("https://x/api/v1/members/me/photo");
    expect(fetchMock.mock.calls[1][1].method).toBe("DELETE");
  });
});

describe("onboarding (PLA-1259)", () => {
  it("puts checklist progress for an item", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "p1", itemId: "item-1", completed: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });

    await c.onboarding.setProgress("item-1", { completed: true, year: 2026 });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/v1/onboarding/progress/item-1");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body)).toEqual({ completed: true, year: 2026 });
  });
});

describe("event scope params (ADR-132)", () => {
  const EVENT = "88888888-8888-4888-8888-888888888888";
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

  it("sends eventId on scholarship and onboarding reads", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => json({ data: [], nextCursor: null }));
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });

    await c.scholarships.stats({ eventId: EVENT });
    await c.scholarships.adminPage({ eventId: EVENT });
    await c.onboarding.progress({ eventId: EVENT, limit: 10 });
    await c.onboarding.customItems({ eventId: EVENT });

    const urls = fetchMock.mock.calls.map(([url]) => new URL(url as string));
    expect(urls.map((url) => url.pathname)).toEqual([
      "/api/v1/scholarships/stats",
      "/api/v1/scholarships/admin-page",
      "/api/v1/onboarding/progress",
      "/api/v1/onboarding/custom-items",
    ]);
    for (const url of urls) expect(url.searchParams.get("eventId")).toBe(EVENT);
    expect(urls[2]?.searchParams.get("limit")).toBe("10");
  });

  it("sends eventId in the checklist progress body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ id: "p1" }));
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });

    await c.onboarding.setProgress("item-1", { completed: true, eventId: EVENT });

    expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body)).toEqual({ completed: true, eventId: EVENT });
  });

  it("creates a custom item for an eventId, so a 409 EVENT_REQUIRED can be retried", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => json({ id: "c1" }));
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });

    await c.onboarding.createCustomItem({ categoryId: "cat-1", name: "Socks", eventId: EVENT });
    await c.onboarding.createCustomItem({ categoryId: "cat-1", name: "Socks", year: 2026 });

    const [eventCall, yearCall] = fetchMock.mock.calls;
    expect(eventCall?.[0]).toBe("https://x/api/v1/onboarding/custom-items");
    expect(JSON.parse(eventCall?.[1].body)).toEqual({ categoryId: "cat-1", name: "Socks", eventId: EVENT });
    expect(JSON.parse(yearCall?.[1].body)).toEqual({ categoryId: "cat-1", name: "Socks", year: 2026 });
  });
});

describe("emails (PLA-1265)", () => {
  it("lists templates", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [{ id: "broadcast", name: "Broadcast", description: "", category: "Communication", codeOnly: false }],
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });

    const templates = await c.emails.listTemplates();

    expect(templates[0].id).toBe("broadcast");
    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/email/templates");
  });

  it("previews a template", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ html: "<html></html>" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });

    const html = await c.emails.previewTemplate("broadcast");

    expect(html).toBe("<html></html>");
    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/email/templates/broadcast/preview");
  });

  it("lists retries with filters", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [], counts: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });

    await c.emails.listRetries({ status: "pending", limit: 10 });

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/email/retries?status=pending&limit=10");
  });
});

describe("documents: signing (PLA-1258)", () => {
  it("signs a document and fetches a download URL", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "sig-1", signedAt: null, signedPdfPath: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ url: "https://signed", signed: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });

    await c.documents.sign("doc/1", { signature: { dataUrl: "data:image/png;base64,AA==", type: "drawn" } });
    const dl = await c.documents.downloadUrl("doc/1");

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/members/documents/doc%2F1/sign");
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");
    expect(fetchMock.mock.calls[1][0]).toBe("https://x/api/v1/members/documents/doc%2F1/download-url");
    expect(dl.signed).toBe(true);
  });
});

describe("documents.sign event scope (#2358 review)", () => {
  it("sends eventId and year in the sign body", async () => {
    // A fresh Response per call: a body can be read only once.
    const fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(JSON.stringify({ id: "sig-1", signedAt: null, signedPdfPath: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });

    await c.documents.sign("doc-1", { eventId: "event-a", strict: true });
    await c.documents.sign("doc-1", { year: 2031 });

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ eventId: "event-a", strict: true });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ year: 2031 });
  });
});

describe("documents.downloadUrl event scope (#2358 review)", () => {
  it("sends eventId or year as query params, and keeps a legacy signal working", async () => {
    const fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(JSON.stringify({ url: "https://signed", signed: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });
    const controller = new AbortController();

    await c.documents.downloadUrl("doc-1", { eventId: "event-a" });
    await c.documents.downloadUrl("doc-1", { year: 2031, signal: controller.signal });

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/members/documents/doc-1/download-url?eventId=event-a");
    expect(fetchMock.mock.calls[1][0]).toBe("https://x/api/v1/members/documents/doc-1/download-url?year=2031");
    expect(fetchMock.mock.calls[1][1].signal).toBe(controller.signal);
  });
});

describe("meetings writes (PLA-1266)", () => {
  it("creates and archives a meeting", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "m1",
            orgId: "o",
            year: 2026,
            title: "Kickoff",
            description: null,
            isMandatory: false,
            targetGroup: "all_members",
            isActive: true,
            dateOptions: [],
          }),
          {
            status: 201,
            headers: { "Content-Type": "application/json" },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "m1", deleted: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });

    await c.meetings.create({ title: "Kickoff", isMandatory: false, targetGroup: "all_members", dateOptions: [] });
    await c.meetings.archive("m1");

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/meetings");
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");
    expect(fetchMock.mock.calls[1][0]).toBe("https://x/api/v1/meetings/m1");
    expect(fetchMock.mock.calls[1][1].method).toBe("DELETE");
  });
});

describe("scholarship writes (PLA-1266)", () => {
  it("creates, updates and removes a scholarship", async () => {
    const row = {
      id: "s1",
      orgId: "o",
      userId: "u",
      year: 2026,
      promoCode: "C",
      discountAmount: "50.00",
      reason: null,
      status: "assigned",
      usedAt: null,
      discountCodeId: null,
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(row), { status: 201, headers: { "Content-Type": "application/json" } }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ...row, status: "used" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "s1", deleted: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });

    await c.scholarships.create({ userId: "u", promoCode: "C", discountAmount: 50 });
    await c.scholarships.updateStatus("s1", "used");
    await c.scholarships.remove("s1");

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/scholarships");
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");
    expect(fetchMock.mock.calls[1][1].method).toBe("PATCH");
    expect(fetchMock.mock.calls[2][1].method).toBe("DELETE");
  });
});

describe("tickets + vehicle passes writes (PLA-1266)", () => {
  it("patches a ticket and a vehicle pass", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "t1",
            orgId: "o",
            userId: "u",
            year: 2026,
            ticketStatus: "have_ticket",
            ticketConfirmationNumber: null,
            ticketNotes: null,
            hasWillCallTicket: null,
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "v1",
            orgId: "o",
            userId: "u",
            year: 2026,
            vehiclePassStatus: "not_needed",
            vehiclePassConfirmation: "VP-123",
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });

    await c.tickets.update("t1", { ticketStatus: "have_ticket" });
    await c.vehiclePasses.update("v1", { vehiclePassStatus: "not_needed", vehiclePassConfirmation: "VP-123" });

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/tickets/t1");
    expect(fetchMock.mock.calls[0][1].method).toBe("PATCH");
    expect(fetchMock.mock.calls[1][0]).toBe("https://x/api/v1/vehicle-passes/v1");
    expect(fetchMock.mock.calls[1][1].method).toBe("PATCH");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body as string)).toEqual({
      vehiclePassStatus: "not_needed",
      vehiclePassConfirmation: "VP-123",
    });
  });
});

describe("admin tickets read", () => {
  it("requests the paginated admin ticket and vehicle-pass projection", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [], nextCursor: null }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const client = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });

    await client.tickets.adminList({ year: 2026, limit: 100, cursor: "next" });

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/tickets/admin?year=2026&limit=100&cursor=next");
  });
});

describe("admin shifts read", () => {
  it("requests shift types with duration", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const client = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });
    await client.shifts.adminTypes();
    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/shifts/types");
  });

  it("requests the admin planner projection", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [], nextCursor: null }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const client = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });
    await client.shifts.adminList({ year: 2026, limit: 100, cursor: "next" });
    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/shifts/admin?year=2026&limit=100&cursor=next");
  });

  it("sends the event scope with the admin planner projection", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [], nextCursor: null }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const client = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });
    await client.shifts.adminList({ eventId: "event-1", limit: 100 });
    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/shifts/admin?eventId=event-1&limit=100");
  });
});

describe("shelter social flow (PLA-1260)", () => {
  it("join, invite, leave and respond", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "a1" }), { status: 201, headers: { "Content-Type": "application/json" } }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "a2" }), { status: 201, headers: { "Content-Type": "application/json" } }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "a1", deleted: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "a1", status: "confirmed" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });

    await c.shelters.join("s1");
    await c.shelters.invite("s1", "u2");
    await c.shelters.leave("a1");
    await c.shelters.respond("a1", true);

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/shelters/s1/join");
    expect(fetchMock.mock.calls[1][1].method).toBe("POST");
    expect(fetchMock.mock.calls[2][1].method).toBe("DELETE");
    expect(fetchMock.mock.calls[3][1].method).toBe("PUT");
  });
});

describe("photoExports (PLA-1217)", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("create POSTs the filter and get/downloadUrl encode the job id", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "j1", status: "queued" }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "j1", status: "completed" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ url: "https://signed/x" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });

    await c.photoExports.create({ eventId: "33333333-3333-4333-8333-333333333333", role: "member", search: "ada" });
    await c.photoExports.get("j/1");
    await c.photoExports.downloadUrl("j/1");

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/photo-exports");
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      eventId: "33333333-3333-4333-8333-333333333333",
      role: "member",
      search: "ada",
    });
    expect(fetchMock.mock.calls[1][0]).toBe("https://x/api/v1/photo-exports/j%2F1");
    expect(fetchMock.mock.calls[2][0]).toBe("https://x/api/v1/photo-exports/j%2F1/download");
  });
});

describe("summerCamp (PLA-1270)", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("listEvents / getMyRsvp / rsvp / cancelRsvp hit the right verbs and paths", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ rsvp: { id: "r1", status: "confirmed" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "r1", status: "confirmed" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "r1", status: "cancelled" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk", memberToken: "member-jwt" });

    await c.summerCamp.listEvents();
    const rsvp = await c.summerCamp.getMyRsvp("e/1");
    await c.summerCamp.rsvp("e/1", { nightsAttending: ["2026-05-01"] });
    await c.summerCamp.cancelRsvp("e/1");

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/summer-camp/events");
    expect(rsvp).toMatchObject({ id: "r1", status: "confirmed" });
    expect(fetchMock.mock.calls[1][0]).toBe("https://x/api/v1/summer-camp/events/e%2F1/rsvp");
    expect(fetchMock.mock.calls[2][1].method).toBe("PUT");
    expect(fetchMock.mock.calls[3][1].method).toBe("DELETE");
  });
});

describe("emails.syncContacts resume cursor", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("starts a fresh sync without a cursor and resumes with the returned one", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ synced: 4, failed: 0, skipped: true, cursor: "cur-1", message: "partial" }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ synced: 2, failed: 0, skipped: false, cursor: null, message: "done" }), {
          status: 200,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });

    const first = await c.emails.syncContacts();
    expect(first.cursor).toBe("cur-1");
    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/email/contacts/sync");

    const final = await c.emails.syncContacts({ cursor: first.cursor });
    expect(final).toMatchObject({ skipped: false, cursor: null });
    expect(fetchMock.mock.calls[1][0]).toBe("https://x/api/v1/email/contacts/sync?cursor=cur-1");
  });
});

describe("member inbox transport", () => {
  beforeEach(() =>
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }))),
  );
  afterEach(() => vi.unstubAllGlobals());
  it("sends member identity and pagination to the dedicated inbox", async () => {
    const client = createClient({ baseUrl: "https://x", apiKey: "pk" }).withMember("member-jwt");
    await client.notifications.inbox({ limit: 100, offset: 100 });
    expect(fetch).toHaveBeenCalledWith(
      "https://x/api/v1/notifications/inbox?limit=100&offset=100",
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer pk", "X-PlayaOS-Member-Token": "member-jwt" }),
      }),
    );
  });
  it("sends only explicit IDs without calling whole-inbox markSeen", async () => {
    const client = createClient({ baseUrl: "https://x", apiKey: "pk" }).withMember("member-jwt");
    await client.notifications.markRead(["notification-1"]);
    expect(fetch).toHaveBeenCalledWith(
      "https://x/api/v1/notifications/inbox/read",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ notificationIds: ["notification-1"] }),
        headers: expect.objectContaining({ "X-PlayaOS-Member-Token": "member-jwt" }),
      }),
    );
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe("original-only photo client payloads", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("posts original-only payloads on both self and admin photo routes", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify({ avatarUrl: "avatar", originalUrl: "original" }), { status: 200 }),
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const client = createClient({ baseUrl: "https://camp.example", apiKey: "pk" }).withMember("member-token");
    await client.members.setPhoto({ originalKey: "member/original.jpg" });
    await client.members.adminSetPhoto("member", { originalKey: "member/original.jpg" });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://camp.example/api/v1/members/me/photo",
      "https://camp.example/api/v1/members/member/photo",
    ]);
    for (const [, init] of fetchMock.mock.calls)
      expect(JSON.parse(init.body)).toEqual({ originalKey: "member/original.jpg" });
  });
});

describe("member self original photo download", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
  afterEach(() => vi.unstubAllGlobals());

  it("dispatches a no-store self read with both credentials and AbortSignal", async () => {
    const receipt = { url: "https://storage.example/signed-original", fileName: "Member.jpg" };
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify(receipt)));
    const signal = new AbortController().signal;
    const client = createClient({ baseUrl: "https://api.example", apiKey: "org-key" }).withMember("actor-token");
    expect(await client.members.selfPhotoDownloadUrl({ signal })).toEqual(receipt);
    expect(fetch).toHaveBeenCalledWith("https://api.example/api/v1/members/me/photo/download-url", {
      headers: { Authorization: "Bearer org-key", "X-PlayaOS-Member-Token": "actor-token" },
      signal,
      cache: "no-store",
    });
  });

  it.each([401, 403, 404, 500])(
    "propagates HTTP %i without falling back to an admin or avatar read",
    async (status) => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Unavailable", code: "UNAVAILABLE" }), { status }),
      );
      const client = createClient({ baseUrl: "https://api.example", apiKey: "org-key" }).withMember("actor-token");
      await expect(client.members.selfPhotoDownloadUrl()).rejects.toMatchObject({ name: "ApiClientError", status });
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );
});

describe("events", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lists published events by default and passes a status filter through", async () => {
    const event = {
      id: "33333333-3333-4333-8333-333333333333",
      name: "Burning Man 2027",
      status: "published",
      startDate: "2027-08-29",
      endDate: "2027-09-06",
      timezone: "America/Los_Angeles",
    };
    const fetchMock = vi
      .fn()
      .mockImplementation(
        async () =>
          new Response(JSON.stringify([event]), { status: 200, headers: { "Content-Type": "application/json" } }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const c = createClient({ baseUrl: "https://x/", apiKey: "pk" });

    await expect(c.events.list()).resolves.toEqual([event]);
    await c.events.list({ status: "draft" });

    expect(fetchMock.mock.calls[0][0]).toBe("https://x/api/v1/events");
    expect(fetchMock.mock.calls[1][0]).toBe("https://x/api/v1/events?status=draft");
  });
});

describe("admin.dues event scope (ADR-132)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

  it("sends eventId on status, summary and payors", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => json({ data: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x", apiKey: "pk" }).withMember("member-jwt");
    await c.admin.dues.status({ eventId: "e-1" });
    await c.admin.dues.summary({ year: 2027 });
    await c.admin.dues.payors({ duesType: "base_dues", eventId: "e-1" });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://x/api/v1/admin/dues/status?eventId=e-1",
      "https://x/api/v1/admin/dues/summary?year=2027",
      "https://x/api/v1/admin/dues/payors?duesType=base_dues&eventId=e-1",
    ]);
  });

  it("dues.create sends eventId and year in the body on both transports", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => json({ paymentId: "p-1" }));
    vi.stubGlobal("fetch", fetchMock);
    const payload = { userId: "u-1", amount: 100, duesCollectionId: "c-1", eventId: "e-1", year: 2027 };

    await createClient({ baseUrl: "https://x", apiKey: "pk" }).withMember("member-jwt").admin.dues.create(payload);
    await createClient({ baseUrl: "https://x", apiKey: "pk" }).admin.dues.create(payload, { accessToken: "jwt" });

    const calls = fetchMock.mock.calls.map(([url, init]) => [url, JSON.parse(String(init.body))]);
    expect(calls).toEqual([
      ["https://x/api/v1/dues", payload],
      ["https://x/api/embed/v1/admin/dues", payload],
    ]);
  });
});
