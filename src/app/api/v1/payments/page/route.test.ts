import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirstOrg = vi.hoisted(() => vi.fn());
const mockFindFirstProfile = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      organizations: { findFirst: mockFindFirstOrg },
      profiles: { findFirst: mockFindFirstProfile },
    },
  },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { POST } = await import("./route");

const MEMBER_ID = "aaaaaaaa-bbbb-4ccc-addd-eeeeeeeeeeee";
const ORG_ID = "11111111-2222-4333-8444-555555555555";

function makeRequest(body: Record<string, unknown>, auth = true): NextRequest {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (auth) headers.Authorization = "Bearer test-token";
  return new Request("http://localhost/api/v1/payments/page", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: { id: "user-1", orgId: ORG_ID, role: "member", email: "a@b.com" } as never,
    error: null,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CROWDED_PAYMENT_URL = "https://crowded.com/pay/abc";
  process.env.GIVEBUTTER_PAGE_URL = "https://givebutter.com/c/abc";
});

describe("POST /api/v1/payments/page", () => {
  it("returns crowded URL with external_reference for a Crowded org", async () => {
    mockAuth();
    mockFindFirstOrg.mockResolvedValue({ financialProvider: "crowded" });
    mockFindFirstProfile.mockResolvedValue({ id: MEMBER_ID });

    const res = await POST(makeRequest({ memberId: MEMBER_ID }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.provider).toBe("crowded");
    expect(data.modalSupported).toBe(false);
    expect(new URL(data.url).searchParams.get("external_reference")).toBe(MEMBER_ID);
  });

  it("returns givebutter URL with playaos_member for a Givebutter org", async () => {
    mockAuth();
    mockFindFirstOrg.mockResolvedValue({ financialProvider: "givebutter" });
    mockFindFirstProfile.mockResolvedValue({ id: MEMBER_ID });

    const res = await POST(makeRequest({ memberId: MEMBER_ID }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.provider).toBe("givebutter");
    expect(data.modalSupported).toBe(true);
    expect(new URL(data.url).searchParams.get("playaos_member")).toBe(MEMBER_ID);
  });

  it("returns 422 when org has no financialProvider", async () => {
    mockAuth();
    mockFindFirstOrg.mockResolvedValue({ financialProvider: null });

    const res = await POST(makeRequest({ memberId: MEMBER_ID }));
    expect(res.status).toBe(422);
  });

  it("returns 400 for a non-UUID memberId", async () => {
    mockAuth();

    const res = await POST(makeRequest({ memberId: "not-a-uuid" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 when memberId is missing", async () => {
    mockAuth();

    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
  });

  it("returns 404 when memberId belongs to a different org", async () => {
    mockAuth();
    mockFindFirstOrg.mockResolvedValue({ financialProvider: "crowded" });
    mockFindFirstProfile.mockResolvedValue(undefined);

    const res = await POST(makeRequest({ memberId: MEMBER_ID }));
    expect(res.status).toBe(404);
  });

  it("returns 401 when no Authorization header is present", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized" });

    const res = await POST(makeRequest({ memberId: MEMBER_ID }, false));
    expect(res.status).toBe(401);
  });
});
