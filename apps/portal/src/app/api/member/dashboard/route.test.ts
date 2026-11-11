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
  getMemberDuesBalance: vi.fn(),
  getMemberScopeDocuments: vi.fn(),
  importantDatesScopeCondition: vi.fn(),
  shiftScopeWhere: vi.fn(),
  findProfile: vi.fn(),
}));

vi.mock("@/lib/member-api-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/member-api-scope")>()),
  getMemberApiEventScope: (...a: unknown[]) => mocks.getMemberApiEventScope(...a),
}));
vi.mock("@/app/member/documents/load-member-documents", () => ({
  getMemberScopeDocuments: (...a: unknown[]) => mocks.getMemberScopeDocuments(...a),
}));
vi.mock("@playa-os/portal-data/payments/dues-scope", () => ({
  getMemberDuesBalance: (...a: unknown[]) => mocks.getMemberDuesBalance(...a),
}));
vi.mock("@playa-os/portal-data/dates/important-dates-scope", () => ({
  importantDatesScopeCondition: (...a: unknown[]) => mocks.importantDatesScopeCondition(...a),
}));
vi.mock("@playa-os/portal-data/shifts/scope", () => ({
  shiftScopeWhere: (...a: unknown[]) => mocks.shiftScopeWhere(...a),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/db/client", () => {
  // Every select chain ends in an empty result, whatever its joins and filters.
  const chain: Record<string, unknown> = {};
  for (const step of ["from", "leftJoin", "innerJoin", "where", "orderBy"]) chain[step] = () => chain;
  chain.limit = async () => [];
  return {
    dbAdmin: {
      select: () => chain,
      query: {
        profiles: { findFirst: (...a: unknown[]) => mocks.findProfile(...a) },
        importantDates: { findMany: async () => [] },
      },
    },
  };
});

import type { NextRequest } from "next/server";

import { getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";

import { GET } from "./route";

const request = new Request("https://test.playaos.app/api/member/dashboard") as unknown as NextRequest;
const EVENT_SCOPE = { kind: "event", event: { id: "evt-a" }, year: 2026 };

function doc(overrides: Record<string, unknown>) {
  return { id: "d", document_type: "waiver", is_signed: false, sign_unavailable_reason: null, ...overrides };
}

/**
 * playa-0i3qp.11.66: the dashboard reads the request's event scope (ADR-132), never the server
 * clock: the scope's dues ledger, shifts, documents and dates, and 409 EVENT_REQUIRED when the
 * year is ambiguous.
 */
describe("GET /api/member/dashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1", orgId: "org-1", email: "m@example.com", role: "member" },
      error: null,
    } as never);
    mocks.getMemberApiEventScope.mockReset().mockResolvedValue(EVENT_SCOPE);
    mocks.getMemberDuesBalance.mockReset().mockResolvedValue(undefined);
    mocks.getMemberScopeDocuments.mockReset().mockResolvedValue([]);
    mocks.importantDatesScopeCondition.mockReset().mockReturnValue(undefined);
    mocks.shiftScopeWhere.mockReset().mockReturnValue(undefined);
    mocks.findProfile.mockReset().mockResolvedValue({
      id: "user-1",
      name: "Ada",
      email: "m@example.com",
      role: "member",
      status: "active",
      referralCode: "ref",
    });
  });

  it("reads the event's ledger, shifts, documents and dates", async () => {
    const res = await GET(request);

    expect(res.status).toBe(200);
    expect(mocks.getMemberDuesBalance).toHaveBeenCalledWith("org-1", "user-1", { year: 2026, eventId: "evt-a" });
    expect(mocks.shiftScopeWhere).toHaveBeenCalledWith({ year: 2026, eventId: "evt-a" });
    expect(mocks.importantDatesScopeCondition).toHaveBeenCalledWith("org-1", {
      kind: "event",
      eventId: "evt-a",
      year: 2026,
    });
    expect(mocks.getMemberScopeDocuments).toHaveBeenCalledWith("org-1", "user-1", EVENT_SCOPE);
  });

  it("reads the configured camp year's annual rows on the annual path", async () => {
    const annual = { kind: "annual", year: 2025 };
    mocks.getMemberApiEventScope.mockResolvedValue(annual);

    await GET(request);

    expect(mocks.getMemberDuesBalance).toHaveBeenCalledWith("org-1", "user-1", { year: 2025 });
    expect(mocks.shiftScopeWhere).toHaveBeenCalledWith({ year: 2025 });
    expect(mocks.importantDatesScopeCondition).toHaveBeenCalledWith("org-1", annual);
    expect(mocks.getMemberScopeDocuments).toHaveBeenCalledWith("org-1", "user-1", annual);
  });

  it("returns the profile and empty sections when the camp has no active year yet", async () => {
    mocks.getMemberApiEventScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });

    const res = await GET(request);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      profile: { id: "user-1", name: "Ada" },
      payment: null,
      shelter: null,
      upcomingShifts: [],
      unsignedDocumentsCount: 0,
      importantDates: [],
    });
    expect(mocks.getMemberDuesBalance).not.toHaveBeenCalled();
    expect(mocks.getMemberScopeDocuments).not.toHaveBeenCalled();
    expect(mocks.shiftScopeWhere).not.toHaveBeenCalled();
    expect(mocks.importantDatesScopeCondition).not.toHaveBeenCalled();
  });

  it("returns 409 EVENT_REQUIRED for an ambiguous year without reading anything", async () => {
    mocks.getMemberApiEventScope.mockResolvedValue({
      kind: "event_required",
      year: 2026,
      candidates: [{ id: "event-a", name: "Burn A", slug: "burn-a", startDate: null, endDate: null }],
    });

    const res = await GET(request);

    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).toContain("EVENT_REQUIRED");
    expect(mocks.findProfile).not.toHaveBeenCalled();
    expect(mocks.getMemberDuesBalance).not.toHaveBeenCalled();
    expect(mocks.getMemberScopeDocuments).not.toHaveBeenCalled();
  });

  it("counts unsigned documents by the documents route's rule", async () => {
    mocks.getMemberScopeDocuments.mockResolvedValue([
      doc({ id: "pending" }),
      doc({ id: "signed", is_signed: true }),
      doc({ id: "unavailable", sign_unavailable_reason: "no_application" }),
      doc({ id: "reference", document_type: "reference" }),
    ]);

    const body = await (await GET(request)).json();

    expect(body.unsignedDocumentsCount).toBe(1);
  });
});
