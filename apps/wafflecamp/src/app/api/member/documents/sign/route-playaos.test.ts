import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ canonicalAuth: vi.fn(), sign: vi.fn(), getMemberPage: vi.fn() }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos", resolveBackend: () => "playaos" }));
vi.mock("@/lib/playaos/api-request", () => ({ authenticatePlayaosApi: m.canonicalAuth }));
vi.mock("@/lib/playaos/client", () => ({ getPlayaos: vi.fn() }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
  apiSuccess: (data: unknown, status = 200) => Response.json(data, { status }),
}));

const { POST } = await import("./route");
const { GET } = await import("../route");

const MEMBER = "11111111-1111-4111-8111-111111111111";
const EVENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EVENT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SIGNATURE = "data:image/png;base64,iVBORw0KGgo=";

function post(body: Record<string, unknown>) {
  return POST(
    new Request("https://test/api/member/documents/sign", {
      method: "POST",
      headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
      body: JSON.stringify({ documentId: "doc-1", signatureDataUrl: SIGNATURE, legalName: "Ada", ...body }),
    }) as NextRequest,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  m.canonicalAuth.mockResolvedValue({
    member: { id: MEMBER },
    domains: { documents: { sign: m.sign, getMemberPage: m.getMemberPage } },
  });
  m.sign.mockResolvedValue("sig-1");
  // A year with two events; the member takes part in event A only, so the page resolves to it.
  m.getMemberPage.mockResolvedValue({ eventId: EVENT_A, requiredDocuments: [], resourceDocuments: [] });
});

describe("POST /api/member/documents/sign on the PlayaOS backend (#2364 review)", () => {
  it("signs an older client's request (no eventId) in the event its documents page resolves to", async () => {
    const res = await post({});
    expect(res.status).toBe(201);
    expect(m.getMemberPage).toHaveBeenCalledWith(expect.any(Number), MEMBER);
    expect(m.sign).toHaveBeenCalledWith("doc-1", SIGNATURE, "Ada", MEMBER, expect.any(Object), EVENT_A);
  });

  it("signs a newer client's explicit eventId without reading the page", async () => {
    expect((await post({ eventId: EVENT_B })).status).toBe(201);
    expect(m.getMemberPage).not.toHaveBeenCalled();
    expect(m.sign).toHaveBeenCalledWith("doc-1", SIGNATURE, "Ada", MEMBER, expect.any(Object), EVENT_B);
  });

  it("signs annual for an explicit null", async () => {
    expect((await post({ eventId: null })).status).toBe(201);
    expect(m.getMemberPage).not.toHaveBeenCalled();
    expect(m.sign).toHaveBeenCalledWith("doc-1", SIGNATURE, "Ada", MEMBER, expect.any(Object), null);
  });
});

describe("GET /api/member/documents on the PlayaOS backend", () => {
  it("returns the eventId the list was read in", async () => {
    const res = await GET(
      new Request("https://test/api/member/documents", { headers: { Authorization: "Bearer token" } }) as NextRequest,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ documents: [], unsignedCount: 0, eventId: EVENT_A });
  });
});
