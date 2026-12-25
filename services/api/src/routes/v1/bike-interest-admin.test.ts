import { OpenAPIHono } from "@hono/zod-openapi";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  listEvent: vi.fn(),
  year: vi.fn(),
  resolve: vi.fn(),
  campYear: vi.fn(),
}));
vi.mock("@playa-os/portal-data/queries/bike-interest-admin", () => ({ listAdminBikeInterest: mocks.list }));
vi.mock("@playa-os/portal-data/queries/bike-interest-admin-event", () => ({
  listAdminBikeInterestForEvent: mocks.listEvent,
}));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: mocks.resolve,
  getEventCampYear: mocks.campYear,
}));
// The configured camp year (null: none configured), read through services/api's configuredCampYear.
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: async (orgId: string) => {
    const year = await mocks.year(orgId);
    return year === null ? null : { year };
  },
}));
vi.mock("../../middleware/with-api-key", () => ({ withApiKeyAndMember: () => [] }));

import { errorHandler } from "../../middleware/error-handler";
import { bikeInterestAdminRouter } from "./bike-interest-admin";

let role: "member" | "admin" = "admin";
let status = "active";
let member = true;
let scope: "members:read" | "members:write" = "members:read";
function request(query = "") {
  const app = new OpenAPIHono();
  app.onError(errorHandler);
  app.use("*", async (c, next) => {
    c.set("apiKey", { orgId: "camp-a", scopes: [scope], keyId: "key", rateLimitPerMinute: null });
    if (member) c.set("member", { role, status, profileId: "profile", supabaseUserId: "sub", email: null });
    await next();
  });
  app.route("/", bikeInterestAdminRouter);
  return app.request(`/admin/bikes/interest${query}`);
}
beforeEach(() => {
  vi.resetAllMocks();
  role = "admin";
  status = "active";
  member = true;
  scope = "members:read";
  mocks.year.mockResolvedValue(2027);
  mocks.list.mockResolvedValue([]);
  mocks.listEvent.mockResolvedValue([]);
  mocks.resolve.mockResolvedValue({ status: "annual", year: 2028 });
  // No camp-year mapping by default: an event's storage year is its start year.
  mocks.campYear.mockImplementation(async (_org: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
  );
});
const EVENT_A = "11111111-1111-4111-8111-111111111111";
const EVENT_B = "22222222-2222-4222-8222-222222222222";
function eventResolution(id: string) {
  return { status: "event", event: { id, name: id, slug: id, startDate: "2028-05-01", status: "published" } };
}
it("uses requested year and verified camp and preserves readiness rows", async () => {
  const data = [
    {
      userId: "member",
      hasConfirmedShelter: true,
      hasUnsignedDocuments: true,
      profiles: { phone: "1", dietaryRestrictions: ["vegan"] },
    },
  ];
  mocks.list.mockResolvedValue(data);
  expect(await (await request("?year=2028")).json()).toEqual({ year: 2028, eventId: null, data });
  expect(mocks.list).toHaveBeenCalledWith("camp-a", 2028);
  expect(mocks.year).not.toHaveBeenCalled();
});
it("defaults to the camp active year, resolved like a year-only request", async () => {
  mocks.resolve.mockResolvedValue({ status: "annual", year: 2027 });
  expect((await request()).status).toBe(200);
  expect(mocks.year).toHaveBeenCalledWith("camp-a");
  expect(mocks.resolve).toHaveBeenCalledWith(expect.objectContaining({ orgId: "camp-a", year: 2027 }));
  expect(mocks.list).toHaveBeenCalledWith("camp-a", 2027);
  expect(mocks.listEvent).not.toHaveBeenCalled();
});
it("reads the configured year's event when a no-parameter request's year has one", async () => {
  // Before: the annual reader for 2027, which drops the event's confirmed shelters and documents.
  mocks.resolve.mockResolvedValue({
    status: "event",
    event: { id: EVENT_A, name: "a", slug: "a", startDate: "2027-08-30", status: "published" },
  });
  mocks.listEvent.mockResolvedValue([{ userId: "in-event" }]);
  expect(await (await request()).json()).toEqual({ year: 2027, eventId: EVENT_A, data: [{ userId: "in-event" }] });
  expect(mocks.listEvent).toHaveBeenCalledWith("camp-a", EVENT_A, 2027);
  expect(mocks.list).not.toHaveBeenCalled();
});
afterEach(() => {
  vi.useRealTimers();
});
it("answers 400 with no configured camp year, never the clock's year (playa-0i3qp.11.5.8)", async () => {
  // Before: the server clock's year (here 2031) and that year's rows. Now: 400, read nothing.
  vi.useFakeTimers({ now: new Date("2031-06-01T12:00:00Z"), toFake: ["Date"] });
  mocks.year.mockResolvedValue(null);
  const res = await request();
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ code: "VALIDATION" });
  expect(mocks.list).not.toHaveBeenCalled();
  expect(mocks.listEvent).not.toHaveBeenCalled();
});
it("reads the requested event's rows, and two same-year events read apart", async () => {
  mocks.resolve.mockImplementation(async ({ eventId }: { eventId: string }) => eventResolution(eventId));
  mocks.listEvent.mockImplementation(async (_org: string, eventId: string) => [{ userId: `in-${eventId}` }]);

  const a = await (await request(`?eventId=${EVENT_A}`)).json();
  const b = await (await request(`?eventId=${EVENT_B}&year=2028`)).json();

  expect(a).toEqual({ year: 2028, eventId: EVENT_A, data: [{ userId: `in-${EVENT_A}` }] });
  expect(b).toEqual({ year: 2028, eventId: EVENT_B, data: [{ userId: `in-${EVENT_B}` }] });
  expect(mocks.listEvent).toHaveBeenCalledWith("camp-a", EVENT_A, 2028);
  expect(mocks.listEvent).toHaveBeenCalledWith("camp-a", EVENT_B, 2028);
  expect(mocks.list).not.toHaveBeenCalled();
});
it("reads an event mapped to camp year 2026 at 2026, though it starts in 2027", async () => {
  mocks.resolve.mockResolvedValue({
    status: "event",
    event: { id: EVENT_A, name: "a", slug: "a", startDate: "2027-01-02", status: "published" },
  });
  mocks.campYear.mockResolvedValue(2026);
  expect(await (await request(`?eventId=${EVENT_A}`)).json()).toMatchObject({ year: 2026, eventId: EVENT_A });
  expect(mocks.campYear).toHaveBeenCalledWith("camp-a", expect.objectContaining({ id: EVENT_A }));
  expect(mocks.listEvent).toHaveBeenCalledWith("camp-a", EVENT_A, 2026);
});
it("reads an undated event at its mapped camp year", async () => {
  mocks.resolve.mockResolvedValue({
    status: "event",
    event: { id: EVENT_A, name: "a", slug: "a", startDate: null, status: "published" },
  });
  mocks.campYear.mockResolvedValue(2025);
  expect(await (await request(`?eventId=${EVENT_A}`)).json()).toMatchObject({ year: 2025, eventId: EVENT_A });
  expect(mocks.listEvent).toHaveBeenCalledWith("camp-a", EVENT_A, 2025);
});
it("reads the year's only event for a year-only request", async () => {
  mocks.resolve.mockResolvedValue(eventResolution(EVENT_A));
  expect(await (await request("?year=2028")).json()).toMatchObject({ year: 2028, eventId: EVENT_A });
  expect(mocks.resolve).toHaveBeenCalledWith({ orgId: "camp-a", year: 2028, eventId: undefined });
  expect(mocks.listEvent).toHaveBeenCalledWith("camp-a", EVENT_A, 2028);
});
it("answers an ambiguous year with 409 EVENT_REQUIRED and lists nothing", async () => {
  const candidate = (id: string) => ({ id, name: id, slug: id, startDate: null, endDate: null, status: "published" });
  mocks.resolve.mockResolvedValue({
    status: "event_required",
    year: 2028,
    candidates: [candidate(EVENT_A), candidate(EVENT_B)],
  });
  const res = await request("?year=2028");
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED", details: { year: 2028 } });
  expect(mocks.list).not.toHaveBeenCalled();
  expect(mocks.listEvent).not.toHaveBeenCalled();
});
it("rejects a foreign event with 404 and a disagreeing year with 400", async () => {
  mocks.resolve.mockResolvedValue({ status: "event_not_found", eventId: EVENT_A });
  expect((await request(`?eventId=${EVENT_A}`)).status).toBe(404);
  mocks.resolve.mockResolvedValue({ status: "year_mismatch", eventId: EVENT_A, year: 2030 });
  expect((await request(`?eventId=${EVENT_A}&year=2030`)).status).toBe(400);
  expect(mocks.listEvent).not.toHaveBeenCalled();
});
it("fails closed for org-only credentials, non-admin and inactive admin", async () => {
  member = false;
  expect((await request()).status).toBe(401);
  member = true;
  role = "member";
  expect((await request()).status).toBe(403);
  role = "admin";
  status = "inactive";
  expect((await request()).status).toBe(403);
  expect(mocks.list).not.toHaveBeenCalled();
});
it("requires read scope and rejects malformed years", async () => {
  scope = "members:write";
  expect((await request()).status).toBe(403);
  scope = "members:read";
  expect((await request("?year=bad")).status).toBe(400);
  expect((await request("?eventId=not-a-uuid")).status).toBe(400);
  expect(mocks.list).not.toHaveBeenCalled();
});
