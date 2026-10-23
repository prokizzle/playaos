import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  auth: vi.fn(),
  dues: vi.fn(),
  backend: vi.fn(),
  canonicalAuth: vi.fn(),
  canonicalRead: vi.fn(),
}));
vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: m.auth,
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
  apiSuccess: (data: unknown) => Response.json(data),
}));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/payments/member-dues-status", () => ({ getMemberDuesStatus: m.dues }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: m.backend }));
vi.mock("@/lib/playaos/api-request", () => ({ authenticatePlayaosApi: m.canonicalAuth }));

import { GET } from "./route";

interface ReadResult {
  data: unknown;
  error: unknown;
}
const request = (query = "") =>
  new Request(`https://camp.test/api/member/dashboard${query}`, {
    headers: { Authorization: "Bearer test" },
  }) as unknown as NextRequest;
const reads = () => ({
  profiles: {
    data: { id: "me", name: "Cat", referral_code: "CAT", playa_name: "Disco", home_city: "Oakland" },
    error: null,
  },
  member_camp_years: { data: { attendance_response: "attending" }, error: null },
  user_payment_status: { data: { amount_owed: 500, amount_paid: 100, payment_status: "partial" }, error: null },
  shelter_assignments: { data: { shelter: { id: "s", name: "Cat House", shelter_type: "rv" } }, error: null },
  shift_signups: {
    data: [
      {
        id: "signup",
        shift: { shift_date: "2026-08-20", start_time: null, end_time: null, shift_type: { name: "Build" } },
      },
    ],
    error: null,
  },
  documents: { data: [{ id: "signed" }, { id: "unsigned" }], error: null },
  document_signatures: { data: [{ document_id: "signed" }], error: null },
  important_dates: { data: [{ id: "date", title: "Packing", date: "2026-08-20" }], error: null },
});
function authenticate(overrides: Record<string, ReadResult> = {}) {
  const results: Record<string, ReadResult> = { ...reads(), ...overrides };
  const calls: { table: string; method: string; args: unknown[] }[] = [];
  const from = vi.fn((table: string) => {
    const chain = Object.assign(Promise.resolve(results[table]), {} as Record<string, unknown>);
    for (const method of ["select", "eq", "gte", "not", "order", "limit", "single", "maybeSingle"])
      chain[method] = (...args: unknown[]) => {
        calls.push({ table, method, args });
        return chain;
      };
    return chain;
  });
  m.auth.mockResolvedValue({ user: { id: "me" }, supabase: { from }, error: null });
  return { from, calls };
}
beforeEach(() => {
  vi.resetAllMocks();
  m.backend.mockReturnValue("legacy");
  m.dues.mockResolvedValue({ data: { has_paid_base_dues: true }, error: null });
});
describe("member dashboard parity foundation", () => {
  it("requires authentication", async () => {
    m.auth.mockResolvedValue({ user: null, error: "Unauthorized" });
    expect((await GET(request())).status).toBe(401);
  });
  it("dispatches canonical reads without legacy fallback", async () => {
    m.backend.mockReturnValue("playaos");
    m.canonicalAuth.mockResolvedValue({
      member: { id: "canonical" },
      domains: { mobileDashboard: { read: m.canonicalRead } },
    });
    m.canonicalRead.mockResolvedValue({ year: 2027, failedSections: [] });
    expect((await GET(request("?dateFrom=2026-08-19"))).status).toBe(200);
    expect(m.canonicalRead).toHaveBeenCalledWith("2026-08-19");
    expect(m.auth).not.toHaveBeenCalled();
    expect(m.dues).not.toHaveBeenCalled();
  });
  it("preserves canonical authentication rejections", async () => {
    m.backend.mockReturnValue("playaos");
    m.canonicalAuth.mockResolvedValue(Response.json({ error: "Unauthorized" }, { status: 401 }));
    expect((await GET(request())).status).toBe(401);
  });
  it("rejects impossible date cutoffs before reading", async () => {
    const { from } = authenticate();
    expect((await GET(request("?dateFrom=2026-02-30"))).status).toBe(400);
    expect(from).not.toHaveBeenCalled();
  });
  it("subtracts completed signatures and returns real dues/attendance", async () => {
    const { calls } = authenticate();
    const response = await GET(request("?dateFrom=2026-08-19"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.unsignedDocumentsCount).toBe(1);
    expect(body.hasPaidBaseDues).toBe(true);
    expect(body.profile.isAttendingThisYear).toBe(true);
    expect(body.profile.playaName).toBe("Disco");
    expect(body.payment.remaining).toBe(400);
    expect(body.failedSections).toEqual([]);
    expect(body.upcomingShifts[0]).toMatchObject({ startTime: "", endTime: "", type: "Build" });
    expect(calls).toContainEqual({ table: "document_signatures", method: "not", args: ["signed_at", "is", null] });
    expect(calls).toContainEqual({ table: "documents", method: "eq", args: ["requires_esignature", true] });
    expect(calls).toContainEqual({ table: "documents", method: "eq", args: ["year", body.year] });
    expect(calls).toContainEqual({ table: "important_dates", method: "eq", args: ["is_visible", true] });
    expect(calls).toContainEqual({ table: "shift_signups", method: "gte", args: ["shift.shift_date", "2026-08-19"] });
    expect(calls).toContainEqual({ table: "shelter_assignments", method: "eq", args: ["shelter.year", body.year] });
  });
  it.each(["documents", "document_signatures"])("marks %s read failures unknown rather than signed", async (table) => {
    authenticate({ [table]: { data: null, error: { message: "offline" } } });
    const body = await (await GET(request())).json();
    expect(body.failedSections).toEqual(["documents"]);
    expect(body.unsignedDocumentsCount).toBe(0);
  });
  it("marks independent failures without hiding valid documents", async () => {
    authenticate({
      user_payment_status: { data: null, error: { message: "offline" } },
      shift_signups: { data: null, error: { message: "offline" } },
    });
    const body = await (await GET(request())).json();
    expect(body.failedSections).toEqual(["payment", "shifts"]);
    expect(body.payment).toBeNull();
    expect(body.unsignedDocumentsCount).toBe(1);
  });
  it("does not turn failed dues status into successful unpaid state", async () => {
    authenticate();
    m.dues.mockResolvedValue({ data: { has_paid_base_dues: false }, error: { message: "offline" } });
    const body = await (await GET(request())).json();
    expect(body.failedSections).toContain("payment");
    expect(body.hasPaidBaseDues).toBe(false);
  });
  it("keeps missing amounts unknown even if status says paid", async () => {
    authenticate({
      user_payment_status: { data: { amount_owed: null, amount_paid: null, payment_status: "paid" }, error: null },
    });
    const body = await (await GET(request())).json();
    expect(body.payment.remaining).toBeNull();
  });
  it("reports missing rows without inventing amounts or attendance", async () => {
    authenticate({
      user_payment_status: { data: null, error: null },
      member_camp_years: { data: null, error: null },
      shelter_assignments: { data: null, error: null },
    });
    const body = await (await GET(request())).json();
    expect(body.payment).toBeNull();
    expect(body.shelter).toBeNull();
    expect(body.profile.isAttendingThisYear).toBe(false);
  });
  it("marks annual and date read failures", async () => {
    authenticate({
      member_camp_years: { data: null, error: { message: "offline" } },
      important_dates: { data: null, error: { message: "offline" } },
    });
    const body = await (await GET(request())).json();
    expect(body.failedSections).toEqual(["profile", "dates"]);
  });
  it("returns 404 for a missing identity and 500 for a failed identity query", async () => {
    authenticate({ profiles: { data: null, error: null } });
    expect((await GET(request())).status).toBe(404);
    authenticate({ profiles: { data: null, error: { message: "offline" } } });
    expect((await GET(request())).status).toBe(500);
  });
});

it("preserves canonical read rejection and never falls back", async () => {
  m.backend.mockReturnValue("playaos");
  m.canonicalAuth.mockResolvedValue({ member: { id: "me" }, domains: { mobileDashboard: { read: m.canonicalRead } } });
  m.canonicalRead.mockRejectedValue(new ApiClientError(409, "CONFLICT", "No active camp year"));
  expect((await GET(request("?dateFrom=2027-08-19"))).status).toBe(409);
  expect(m.auth).not.toHaveBeenCalled();
});
