import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  bearer: vi.fn(),
  cookie: vi.fn(),
  booking: vi.fn(),
  legacy: vi.fn(() => {
    throw new Error("Legacy reached");
  }),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos" }));
vi.mock("@/lib/playaos/request", () => ({ getPlayaosBearerMember: mocks.bearer, requirePlayaosMember: mocks.cookie }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: mocks.legacy }));
vi.mock("@/lib/api/auth", async (original) => ({
  ...(await original<typeof import("@/lib/api/auth")>()),
  getAuthenticatedUser: mocks.legacy,
}));

import { GET } from "./route";

const id = "12345678-1234-1234-1234-123456789abc";
beforeEach(() => {
  vi.clearAllMocks();
});
it("downloads actual booking ICS using a verified web admin cookie", async () => {
  mocks.cookie.mockResolvedValue({
    member: { id: "m1", role: "admin" },
    domains: { scheduling: { booking: mocks.booking } },
  });
  mocks.booking.mockResolvedValue({
    id,
    candidateName: "Person",
    candidateEmail: "person@example.test",
    timezone: "UTC",
    applicationId: "a1",
    startsAt: "2026-10-09T10:00:00Z",
    endsAt: "2026-10-09T10:30:00Z",
  });
  const response = await GET(new Request("https://camp.test/api/admin/interviews/x/ical") as never, {
    params: Promise.resolve({ bookingId: id }),
  });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("text/calendar");
  expect(await response.text()).toContain("SUMMARY:Interview: Person");
  expect(mocks.booking).toHaveBeenCalledWith(id);
  expect(mocks.legacy).not.toHaveBeenCalled();
});
it("rejects explicit invalid bearer without cookie fallback", async () => {
  mocks.bearer.mockResolvedValue(null);
  const response = await GET(
    new Request("https://camp.test/api/admin/interviews/x/ical", { headers: { authorization: "Bearer bad" } }) as never,
    { params: Promise.resolve({ bookingId: id }) },
  );
  expect(response.status).toBe(401);
  expect(mocks.cookie).not.toHaveBeenCalled();
  expect(mocks.legacy).not.toHaveBeenCalled();
});
