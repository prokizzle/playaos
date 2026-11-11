import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  apiError: vi.fn(
    (msg: string, status: number) =>
      new Response(JSON.stringify({ error: msg }), { status, headers: { "content-type": "application/json" } }),
  ),
  apiSuccess: vi.fn(
    (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  ),
  getAuthenticatedUser: vi.fn(),
}));

const mocks = vi.hoisted(() => ({
  getMemberApiEventScope: vi.fn(),
  getMemberScopeDocuments: vi.fn(),
}));

vi.mock("@/lib/member-api-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/member-api-scope")>()),
  getMemberApiEventScope: (...a: unknown[]) => mocks.getMemberApiEventScope(...a),
}));
vi.mock("@/app/member/documents/load-member-documents", () => ({
  getMemberScopeDocuments: (...a: unknown[]) => mocks.getMemberScopeDocuments(...a),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import type { NextRequest } from "next/server";

import { getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";

import type { MemberDocument } from "@/app/member/documents/types";

import { GET } from "./route";

const EVENT_SCOPE = { kind: "event", event: { id: "evt-a", year: 2026 } };

function doc(overrides: Partial<MemberDocument>): MemberDocument {
  return {
    id: "d",
    name: "Doc",
    description: null,
    document_type: "waiver",
    deadline: null,
    file_path: null,
    content: null,
    is_signed: false,
    signed_at: null,
    requires_esignature: true,
    signed_pdf_path: null,
    ...overrides,
  };
}

const request = new Request("https://test.playaos.app/api/member/documents") as unknown as NextRequest;

describe("GET /api/member/documents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1", orgId: "org-1", email: "m@example.com", role: "member" },
      error: null,
    } as never);
    mocks.getMemberApiEventScope.mockReset().mockResolvedValue(EVENT_SCOPE);
    mocks.getMemberScopeDocuments.mockReset().mockResolvedValue([]);
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized", status: 401 } as never);
    const res = await GET(request);
    expect(res.status).toBe(401);
    expect(mocks.getMemberScopeDocuments).not.toHaveBeenCalled();
  });

  it("returns 409 EVENT_REQUIRED for an ambiguous year without loading documents", async () => {
    mocks.getMemberApiEventScope.mockResolvedValue({
      kind: "event_required",
      year: 2026,
      candidates: [{ id: "event-a", name: "Burn A", slug: "burn-a", startDate: null, endDate: null }],
    });
    const res = await GET(request);
    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).toContain("EVENT_REQUIRED");
    expect(mocks.getMemberScopeDocuments).not.toHaveBeenCalled();
  });

  it("loads the request scope's documents with the member's signatures", async () => {
    await GET(request);
    expect(mocks.getMemberScopeDocuments).toHaveBeenCalledWith("org-1", "user-1", EVENT_SCOPE);
  });

  it("reports signed state as the loader computes it, and counts unsigned signable documents", async () => {
    mocks.getMemberScopeDocuments.mockResolvedValue([
      // Signed only outside event A: the loader says unsigned, so the list must too.
      doc({ id: "w1", name: "Waiver", is_signed: false, prior_signed_at: "2025-08-01T00:00:00Z" }),
      doc({ id: "r1", name: "Rules", document_type: "required", is_signed: true, signed_at: "2026-05-01T00:00:00Z" }),
      doc({ id: "g1", name: "Guide", document_type: "guide", file_path: "org-1/guide.pdf" }),
    ]);
    const res = await GET(request);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.unsignedCount).toBe(1);
    expect(body.documents).toEqual([
      expect.objectContaining({ id: "g1", type: "reference", status: "pending", isRequired: false }),
      expect.objectContaining({
        id: "r1",
        type: "agreement",
        status: "signed",
        signedAt: "2026-05-01T00:00:00Z",
        isRequired: true,
      }),
      expect.objectContaining({ id: "w1", title: "Waiver", type: "agreement", status: "pending", isRequired: true }),
    ]);
  });

  it("marks a waiver the member cannot sign for the event unavailable and does not count it (#2358 review)", async () => {
    mocks.getMemberScopeDocuments.mockResolvedValue([
      doc({ id: "w1", name: "Waiver", sign_unavailable_reason: "Your camp needs to publish a waiver for this event" }),
      doc({ id: "w2", name: "Rules", sign_unavailable_reason: null }),
    ]);
    const body = await (await GET(request)).json();
    expect(body.unsignedCount).toBe(1);
    expect(body.documents).toEqual([
      expect.objectContaining({ id: "w2", status: "pending", signUnavailableReason: null }),
      expect.objectContaining({
        id: "w1",
        status: "unavailable",
        signUnavailableReason: "Your camp needs to publish a waiver for this event",
        isRequired: true,
      }),
    ]);
  });

  it("orders by type, then name", async () => {
    mocks.getMemberScopeDocuments.mockResolvedValue([
      doc({ id: "b", name: "B", document_type: "waiver" }),
      doc({ id: "a", name: "A", document_type: "waiver" }),
      doc({ id: "c", name: "C", document_type: "policy" }),
    ]);
    const body = await (await GET(request)).json();
    expect(body.documents.map((d: { id: string }) => d.id)).toEqual(["c", "a", "b"]);
  });

  it("returns 500 and logs when loading fails", async () => {
    mocks.getMemberScopeDocuments.mockRejectedValue(new Error("db down"));
    const res = await GET(request);
    expect(res.status).toBe(500);
    expect(logError).toHaveBeenCalled();
  });
});
