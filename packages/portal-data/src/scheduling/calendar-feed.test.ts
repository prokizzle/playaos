import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  subscription: vi.fn(),
  actor: vi.fn(),
  select: vi.fn(),
  where: vi.fn(),
  year: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { profileCalendarFeedTokens: { findFirst: m.subscription }, profiles: { findFirst: m.actor } },
    select: m.select,
  },
}));
vi.mock("../queries/active-year", () => ({ getActiveYear: m.year }));
const { getInterviewCalendarFeed } = await import("./calendar-feed");
const params = (where: unknown) => new PgDialect().sqlToQuery(where as never).params;
beforeEach(() => {
  vi.resetAllMocks();
  const chain = { from: () => chain, innerJoin: () => chain, where: m.where };
  m.select.mockReturnValue(chain);
  m.where.mockReturnValue({ orderBy: () => [] });
  m.year.mockResolvedValue({ year: 2030 });
  m.subscription.mockResolvedValue({ profileId: "admin" });
});
it("never loads bookings for an unknown token", async () => {
  m.subscription.mockResolvedValue(undefined);
  await expect(getInterviewCalendarFeed("org", "token", "all")).resolves.toBeNull();
  expect(m.actor).not.toHaveBeenCalled();
  expect(m.select).not.toHaveBeenCalled();
  expect(params(m.subscription.mock.calls[0][0].where)).toEqual(expect.arrayContaining(["org", "token"]));
});
it("never loads bookings for a token whose holder is not an active admin", async () => {
  m.actor.mockResolvedValue(undefined);
  await expect(getInterviewCalendarFeed("org", "token", "all")).resolves.toBeNull();
  expect(m.select).not.toHaveBeenCalled();
  expect(params(m.actor.mock.calls[0][0].where)).toEqual(
    expect.arrayContaining(["org", "admin", "active", "super_admin"]),
  );
});
it("pins feed queries to key org and active data year", async () => {
  m.actor.mockResolvedValue({ id: "admin" });
  await getInterviewCalendarFeed("org", "token", "interviewer");
  expect(params(m.where.mock.calls[0][0])).toEqual(
    expect.arrayContaining(["org", "2030-01-01", "2031-01-01", "interviewer"]),
  );
});
it("reads the event's applicant bookings instead of a year window on the event path (ADR-132)", async () => {
  m.actor.mockResolvedValue({ id: "admin" });
  const subquery = { from: () => ({ where: (w: unknown) => ({ sub: w }) }) };
  const chain = { from: () => chain, innerJoin: () => chain, where: m.where };
  m.select.mockReturnValueOnce(chain).mockReturnValueOnce(subquery);
  const resolveScope = vi.fn().mockResolvedValue({ year: 2031, eventId: "event-a" });
  await getInterviewCalendarFeed("org", "token", "all", resolveScope);
  expect(m.year).not.toHaveBeenCalled();
  expect(resolveScope).toHaveBeenCalledOnce();
  const where = m.where.mock.calls[0][0];
  expect(params(where)).not.toContain("2031-01-01");
});
it("resolves the scope only after accepting the token", async () => {
  m.subscription.mockResolvedValue(undefined);
  const resolveScope = vi.fn();
  await expect(getInterviewCalendarFeed("org", "token", "all", resolveScope)).resolves.toBeNull();
  expect(resolveScope).not.toHaveBeenCalled();
});
it("uses an explicit annual year window without reading the active year", async () => {
  m.actor.mockResolvedValue({ id: "admin" });
  await getInterviewCalendarFeed("org", "token", "all", async () => ({ year: 2028 }));
  expect(m.year).not.toHaveBeenCalled();
  expect(params(m.where.mock.calls[0][0])).toEqual(expect.arrayContaining(["org", "2028-01-01", "2029-01-01"]));
});
it("keeps the year's unscoped applicants' bookings on the event path (ADR-132)", async () => {
  m.actor.mockResolvedValue({ id: "admin" });
  const applicantWhere = vi.fn((w: unknown) => ({ sub: w }));
  const chain = { from: () => chain, innerJoin: () => chain, where: m.where };
  m.select.mockReturnValueOnce(chain).mockReturnValueOnce({ from: () => ({ where: applicantWhere }) });
  await getInterviewCalendarFeed("org", "token", "all", async () => ({ year: 2031, eventId: "event-a" }));
  const query = new PgDialect().sqlToQuery(applicantWhere.mock.calls[0][0] as never);
  expect(query.sql).toContain(
    '("applications"."event_id" = $2 or ("applications"."event_id" is null and "applications"."year" = $3))',
  );
  expect(query.params).toEqual(["org", "event-a", 2031]);
});
