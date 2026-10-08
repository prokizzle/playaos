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
