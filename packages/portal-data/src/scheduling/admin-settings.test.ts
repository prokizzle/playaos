import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  links: vi.fn(),
  profile: vi.fn(),
  feedToken: vi.fn(),
  interviewer: vi.fn(),
  onConflictDoUpdate: vi.fn(),
  execute: vi.fn(),
  insert: vi.fn(),
  values: vi.fn(),
  returning: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { interviewers: { findFirst: m.interviewer }, bookingLinks: { findMany: m.links } },
    transaction: async (fn: (tx: unknown) => unknown) =>
      fn({
        query: {
          profiles: { findFirst: m.profile },
          profileCalendarFeedTokens: { findFirst: m.feedToken },
          interviewers: { findFirst: m.interviewer },
        },
        execute: m.execute,
        insert: m.insert,
        update: () => ({ set: m.set }),
        delete: m.remove,
      }),
  },
}));
vi.mock("../google/tokens", () => ({ hasGoogleTokens: vi.fn() }));
const { getSchedulingSettings, runSchedulingOperation, schedulingOperationSchema } = await import("./admin-settings");
beforeEach(() => {
  vi.resetAllMocks();
  m.profile.mockResolvedValue({ id: "self" });
  m.feedToken.mockResolvedValue({ token: "original" });
  m.interviewer.mockResolvedValue({ id: "interviewer", userId: "self" });
  m.insert.mockReturnValue({ values: m.values });
  m.values.mockReturnValue({ returning: m.returning, onConflictDoUpdate: m.onConflictDoUpdate });
  m.set.mockReturnValue({ where: vi.fn() });
  m.remove.mockReturnValue({ where: () => ({ returning: m.returning }) });
});
it("returns existing subscription without rotating or adding interviewer", async () => {
  await expect(runSchedulingOperation("org", "self", { action: "feed_settings" })).resolves.toEqual({
    token: "original",
    interviewerId: "interviewer",
  });
  expect(m.set).not.toHaveBeenCalled();
  expect(m.insert).not.toHaveBeenCalled();
});
it("creates the subscription in the server-only token table, never on profiles", async () => {
  m.feedToken.mockResolvedValue(undefined);
  m.values.mockResolvedValue(undefined);
  const result = await runSchedulingOperation("org", "self", { action: "feed_settings" });
  expect(result).toEqual({ token: expect.stringMatching(/^[a-f0-9-]{36}$/), interviewerId: "interviewer" });
  expect(m.values).toHaveBeenCalledWith({ profileId: "self", orgId: "org", token: result.token });
  expect(m.set).not.toHaveBeenCalled();
});
it("rotates subscription only for verified actor", async () => {
  const result = await runSchedulingOperation("org", "self", { action: "rotate_feed" });
  expect(result.token).toMatch(/^[a-f0-9-]{36}$/);
  expect(result.token).not.toBe("original");
  expect(m.values).toHaveBeenCalledWith({ profileId: "self", orgId: "org", token: result.token });
  expect(m.onConflictDoUpdate).toHaveBeenCalledWith(
    expect.objectContaining({ set: expect.objectContaining({ token: result.token }) }),
  );
  expect(m.set).not.toHaveBeenCalled();
});
it("does not rotate a token for a profile outside the org", async () => {
  m.profile.mockResolvedValue(undefined);
  await expect(runSchedulingOperation("org", "other", { action: "rotate_feed" })).rejects.toMatchObject({
    code: "not_found",
  });
  expect(m.insert).not.toHaveBeenCalled();
});
it("refuses another interviewer's availability", async () => {
  await expect(
    runSchedulingOperation("org", "self", {
      action: "add_availability",
      interviewerId: "other",
      input: { dayOfWeek: 2, startTime: "09:00", endTime: "10:00", timezone: "UTC" },
    }),
  ).rejects.toMatchObject({ code: "not_found" });
  expect(m.insert).not.toHaveBeenCalled();
});
it("does not remove missing or foreign override", async () => {
  m.returning.mockResolvedValue([]);
  await expect(runSchedulingOperation("org", "self", { action: "delete_override", id: "other" })).rejects.toMatchObject(
    { code: "not_found" },
  );
});
it("clears obsolete external URL when switching to manual", async () => {
  await runSchedulingOperation("org", "self", { action: "set_type", schedulingType: "manual" });
  expect(m.set).toHaveBeenCalledWith(
    expect.objectContaining({ externalSchedulingUrl: null, isActive: true, schedulingType: "manual" }),
  );
});
it("rejects invalid timezone, backwards windows and executable URLs", () => {
  const id = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  expect(
    schedulingOperationSchema.safeParse({
      action: "add_availability",
      interviewerId: id,
      input: { dayOfWeek: 1, startTime: "10:00", endTime: "09:00", timezone: "UTC" },
    }).success,
  ).toBe(false);
  expect(
    schedulingOperationSchema.safeParse({
      action: "add_availability",
      interviewerId: id,
      input: { dayOfWeek: 1, startTime: "09:00", endTime: "10:00", timezone: "wrong" },
    }).success,
  ).toBe(false);
  expect(
    schedulingOperationSchema.safeParse({
      action: "set_type",
      schedulingType: "external",
      externalUrl: "javascript:alert(1)",
    }).success,
  ).toBe(false);
});

it("reads active camp booking configuration even before interviewer setup", async () => {
  m.interviewer.mockResolvedValue(null);
  m.links.mockResolvedValue([{ id: "link", title: "Camp interview" }]);
  const snapshot = await getSchedulingSettings("camp", "actor-profile");
  expect(snapshot.bookingLinks).toEqual([{ id: "link", title: "Camp interview" }]);
  expect(snapshot.interviewer).toBeNull();
  const query = m.links.mock.calls[0][0];
  expect(query.columns).toEqual({ id: true, title: true });
  const { PgDialect } = await import("drizzle-orm/pg-core");
  const sql = new PgDialect().sqlToQuery(query.where);
  expect(sql.params).toEqual(["camp", true]);
  expect(sql.sql).toContain('"booking_links"."org_id"');
  expect(sql.sql).toContain('"booking_links"."is_active"');
});
it("keeps unavailable booking configuration distinct from no active links", async () => {
  m.interviewer.mockResolvedValue(null);
  m.links.mockResolvedValue([]);
  expect((await getSchedulingSettings("camp", "actor")).bookingLinks).toEqual([]);
  m.links.mockRejectedValue(new Error("unavailable"));
  await expect(getSchedulingSettings("camp", "actor")).rejects.toThrow("unavailable");
});
