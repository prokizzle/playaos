import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "./client.js";
import { ApiClientError } from "./error.js";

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
    await c.shifts.list({ year: 2024, publishedOnly: false, fromDate: undefined });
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

  it("dues.list sends query params", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    const c = createClient({ baseUrl: "https://x", apiKey: "pk" });
    await c.dues.list({ userId: "u-1", year: 2026 });
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe("https://x/api/v1/dues?userId=u-1&year=2026");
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
});
