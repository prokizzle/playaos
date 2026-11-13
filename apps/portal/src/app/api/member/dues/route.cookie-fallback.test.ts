import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// playa-0i3qp.11.136, end to end: the real portal middleware forwards the request headers, and the
// real dues route resolves its scope from them (request-event-scope.ts). Only auth and the data
// lookups underneath are mocked. A write with the remembered cookie naming event B and no
// `?eventId=` must land in the configured year's event, never in B.
const h = vi.hoisted(() => ({
  requestHeaders: new Map<string, string>(),
  verifySupabaseJwt: vi.fn(),
  supabaseClaimsToOrgContext: vi.fn(),
  getActiveYear: vi.fn(),
  resolveEventScope: vi.fn(),
  resolveEventContextSelection: vi.fn(),
  loadEventComparisonYear: vi.fn(),
  select: vi.fn(),
  auth: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({ auth: { getSession: vi.fn(), getUser: vi.fn() } })),
}));
vi.mock("@playa-os/auth/supabase", () => ({
  extractBearerToken: (header: string | null | undefined) =>
    header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() || null : null,
  looksLikeSupabaseJwt: (token: string) => token === "supabase-token",
  verifySupabaseJwt: (...args: unknown[]) => h.verifySupabaseJwt(...args),
  supabaseClaimsToOrgContext: (...args: unknown[]) => h.supabaseClaimsToOrgContext(...args),
}));
vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: h.auth,
  apiError: (message: string, status: number) => Response.json({ error: message }, { status }),
  apiSuccess: <T>(data: T, status = 200) => Response.json(data, { status }),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));
// The route reads the headers the middleware forwarded, exactly as Next.js hands them on.
vi.mock("next/headers", () => ({ headers: async () => new Headers([...h.requestHeaders]) }));
vi.mock("@playa-os/portal-auth", () => ({
  resolveEventContextSelection: (...args: unknown[]) => h.resolveEventContextSelection(...args),
  resolveEventContextAccess: vi.fn(),
}));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  resolveEventScope: (...args: unknown[]) => h.resolveEventScope(...args),
}));
vi.mock("@playa-os/portal-data/members/event-requirement-status", () => ({
  loadEventComparisonYear: (...args: unknown[]) => h.loadEventComparisonYear(...args),
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: (...args: unknown[]) => h.getActiveYear(...args),
}));
vi.mock("@playa-os/portal-data/dues/select-member-tier", () => ({
  selectMemberDuesTier: (...args: unknown[]) => h.select(...args),
}));

const { default: middleware } = await import("../../../../middleware");
const { POST } = await import("./route");

const HOST = "my-camp.playaos.app";
const ORG_ID = "00000000-0000-4000-8000-000000000002";
const PROFILE_ID = "00000000-0000-4000-8000-000000000003";
const ACTIVE_YEAR = 2026;
const event = (id: string, name: string) => ({
  id,
  name,
  slug: name.toLowerCase().replace(/ /g, "-"),
  startDate: "2026-08-24",
  endDate: "2026-09-01",
  status: "published",
  timezone: "America/Los_Angeles",
});
// The configured year's single event, and the event another tab last remembered.
const EVENT_A = event("00000000-0000-4000-8000-0000000000aa", "Burn A");
const EVENT_B = event("00000000-0000-4000-8000-0000000000bb", "Burn B");

function duesRequest(query = "") {
  return new NextRequest(`https://${HOST}/api/member/dues${query}`, {
    method: "POST",
    headers: {
      host: HOST,
      authorization: "Bearer supabase-token",
      cookie: `playaos-event-context=${EVENT_B.id}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ tier: "base_dues" }),
  });
}

/** Run the request through the middleware, then the route with the headers it forwarded. */
async function sendThroughPortal(query = "") {
  const forwarded = await middleware(duesRequest(query));
  h.requestHeaders.clear();
  const prefix = "x-middleware-request-";
  for (const [name, value] of forwarded.headers) {
    if (name.startsWith(prefix)) h.requestHeaders.set(name.slice(prefix.length), value);
  }
  return POST(duesRequest(query));
}

const selectedEventIds = () =>
  h.resolveEventContextSelection.mock.calls.map((call) => (call[1] as { eventId: string }).eventId);

beforeEach(() => {
  vi.clearAllMocks();
  h.verifySupabaseJwt.mockResolvedValue({ ok: true, claims: { sub: "sb-1", role: "authenticated" } });
  h.supabaseClaimsToOrgContext.mockReturnValue({
    ok: true,
    context: { supabaseUserId: "sb-1", orgId: ORG_ID, profileId: PROFILE_ID, role: "member" },
  });
  h.auth.mockResolvedValue({ user: { id: PROFILE_ID, orgId: ORG_ID, role: "member" }, error: null });
  h.getActiveYear.mockResolvedValue({ year: ACTIVE_YEAR, orgId: ORG_ID, status: "active" });
  h.resolveEventScope.mockResolvedValue({ status: "event", event: EVENT_A });
  h.resolveEventContextSelection.mockImplementation(
    async (_actor: unknown, selection: { eventId: string }) =>
      [EVENT_A, EVENT_B].find((candidate) => candidate.id === selection.eventId) ?? null,
  );
  h.loadEventComparisonYear.mockResolvedValue(ACTIVE_YEAR);
  h.select.mockResolvedValue({ feeTierId: "tier-1", name: "base_dues", displayName: "Base", amount: 995 });
});

describe("POST /api/member/dues through the portal middleware", () => {
  it("cookie B and no eventId: the write lands in the configured year's event, never in B", async () => {
    const res = await sendThroughPortal();

    expect(res.status).toBe(200);
    expect(h.requestHeaders.has("x-playaos-event-id")).toBe(false);
    expect(h.select).toHaveBeenCalledWith(ORG_ID, PROFILE_ID, { year: ACTIVE_YEAR, eventId: EVENT_A.id }, "base_dues");
    expect(selectedEventIds()).not.toContain(EVENT_B.id);
  });

  it("control: an explicit ?eventId=B does reach the route, so the chain carries a selection", async () => {
    const res = await sendThroughPortal(`?eventId=${EVENT_B.id}`);

    expect(res.status).toBe(200);
    expect(h.requestHeaders.get("x-playaos-event-id")).toBe(EVENT_B.id);
    expect(h.select).toHaveBeenCalledWith(ORG_ID, PROFILE_ID, { year: ACTIVE_YEAR, eventId: EVENT_B.id }, "base_dues");
  });
});
