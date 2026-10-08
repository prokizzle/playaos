import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  select: vi.fn(),
  where: vi.fn(),
  lock: vi.fn(),
  limit: vi.fn(),
  set: vi.fn(),
  updateWhere: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { transaction: mocks.transaction, select: mocks.select } }));

import { normalizePushPreferences, updateMemberPushPreferences } from "./push-preferences";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation((fn) => fn({ select: mocks.select, update: () => ({ set: mocks.set }) }));
  mocks.select.mockReturnValue({ from: () => ({ where: mocks.where }) });
  mocks.where.mockReturnValue({ for: mocks.lock });
  mocks.lock.mockReturnValue({ limit: mocks.limit });
  mocks.limit.mockResolvedValue([{ prefs: { shift_reminders: false, event_updates: false } }]);
  mocks.set.mockReturnValue({ where: mocks.updateWhere });
});
describe("push preference merge", () => {
  it("locks and scopes the row before merging only requested fields", async () => {
    const prefs = await updateMemberPushPreferences("org", "member", { payment_reminders: false });
    expect(prefs).toEqual({
      shift_reminders: false,
      event_updates: false,
      camp_announcements: true,
      payment_reminders: false,
      document_requests: true,
    });
    expect(mocks.lock).toHaveBeenCalledWith("update");
    const dialect = new PgDialect();
    expect(dialect.sqlToQuery(mocks.where.mock.calls[0][0]).params).toEqual(["member", "org"]);
    expect(dialect.sqlToQuery(mocks.updateWhere.mock.calls[0][0]).params).toEqual(["member", "org"]);
    expect(mocks.set).toHaveBeenCalledWith({ pushNotificationPrefs: prefs });
  });
  it("does not write a missing profile", async () => {
    mocks.limit.mockResolvedValue([]);
    expect(await updateMemberPushPreferences("org", "member", { shift_reminders: false })).toBeNull();
    expect(mocks.set).not.toHaveBeenCalled();
  });
  it("rejects empty updates before transaction", async () => {
    await expect(updateMemberPushPreferences("org", "member", {})).rejects.toThrow("No preferences to update");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("normalizes corrupt stored values without losing explicit opt-outs", () => {
    expect(normalizePushPreferences({ shift_reminders: false, event_updates: "false" })).toMatchObject({
      shift_reminders: false,
      event_updates: true,
    });
  });
});
