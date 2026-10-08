import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as authorize } from "./authorize/route";
import { POST as logout } from "./logout/route";
import { POST as token } from "./token/route";

const SUPABASE = "https://proj.supabase.co";

describe("OAuth facade routes", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_x");
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("authorize redirects to Supabase with the query string intact", () => {
    const res = authorize(
      new Request("https://auth.playaos.app/oauth/authorize?response_type=code&client_id=c1&state=s%2F1"),
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(
      `${SUPABASE}/auth/v1/oauth/authorize?response_type=code&client_id=c1&state=s%2F1`,
    );
  });

  it("token forwards the form body and relays status, body and content-type", async () => {
    fetchMock.mockResolvedValue(
      new Response('{"error":"invalid_grant"}', { status: 400, headers: { "content-type": "application/json" } }),
    );
    const body = "grant_type=refresh_token&refresh_token=r1&client_id=c1&client_secret=s1";

    const res = await token(
      new Request("https://auth.playaos.app/oauth/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body,
      }),
    );

    expect(res.status).toBe(400);
    expect(await res.text()).toBe('{"error":"invalid_grant"}');
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("pragma")).toBe("no-cache");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${SUPABASE}/auth/v1/oauth/token`);
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("manual");
    expect(init.body).toBe(body);
    const headers = new Headers(init.headers);
    expect(headers.get("content-type")).toBe("application/x-www-form-urlencoded");
    expect(headers.get("apikey")).toBe("sb_publishable_x");
  });

  it("logout forwards the bearer token and scope", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    const res = await logout(
      new Request("https://auth.playaos.app/oauth/logout?scope=local", {
        method: "POST",
        headers: { authorization: "Bearer at1" },
      }),
    );

    expect(res.status).toBe(204);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${SUPABASE}/auth/v1/logout?scope=local`);
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer at1");
  });
});
