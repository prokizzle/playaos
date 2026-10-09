import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ execute: vi.fn(), select: vi.fn(), limit: vi.fn() }));
vi.mock("../client", () => ({ dbAdmin: { execute: mocks.execute, select: mocks.select } }));

import { isAccountDeletionPending } from "./account-deletion";

const dialect = new PgDialect();
const USER = "11111111-1111-4111-8111-111111111111";

describe("account deletion rollout guard", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.execute.mockResolvedValue([{ marker_exists: true }]);
    mocks.select.mockReturnValue({ from: () => ({ where: () => ({ limit: mocks.limit }) }) });
    mocks.limit.mockResolvedValue([]);
  });
  it.each(["pending", "completed"])("rejects a %s identity when the marker table exists", async (status) => {
    mocks.limit.mockResolvedValue([{ id: USER, status }]);
    expect(await isAccountDeletionPending(USER)).toBe(true);
    expect(mocks.select).toHaveBeenCalledOnce();
    expect(mocks.execute).toHaveBeenCalledOnce();
  });
  it("allows an unmarked identity when the marker table exists", async () => {
    expect(await isAccountDeletionPending(USER)).toBe(false);
    expect(mocks.select).toHaveBeenCalledOnce();
  });
  it("permits only a successful pre-first-migration history lookup", async () => {
    mocks.execute
      .mockResolvedValueOnce([{ marker_exists: false }])
      .mockResolvedValueOnce([{ migration_recorded: false }]);
    expect(await isAccountDeletionPending(USER)).toBe(false);
    expect(mocks.select).not.toHaveBeenCalled();
    const queries = mocks.execute.mock.calls.map(([query]) => dialect.sqlToQuery(query));
    expect(queries[0].sql).toContain("to_regclass('public.account_deletions')");
    expect(queries[1].sql).toContain("supabase_migrations.schema_migrations");
    expect(queries[1].params).toContain("20261008190000");
  });
  it("fails closed if applied migration history exists but the marker table disappeared", async () => {
    mocks.execute
      .mockResolvedValueOnce([{ marker_exists: false }])
      .mockResolvedValueOnce([{ migration_recorded: true }]);
    await expect(isAccountDeletionPending(USER)).rejects.toThrow("Account deletion");
    expect(mocks.select).not.toHaveBeenCalled();
  });
  it.each(["missing history schema", "history permission denied", "history connection failure"])(
    "propagates %s instead of enabling pre-feature compatibility",
    async (message) => {
      const failure = new Error(message);
      mocks.execute.mockResolvedValueOnce([{ marker_exists: false }]).mockRejectedValueOnce(failure);
      await expect(isAccountDeletionPending(USER)).rejects.toBe(failure);
      expect(mocks.select).not.toHaveBeenCalled();
    },
  );
  it("propagates the catalog lookup failure", async () => {
    const failure = new Error("catalog unavailable");
    mocks.execute.mockRejectedValue(failure);
    await expect(isAccountDeletionPending(USER)).rejects.toBe(failure);
  });
  it("propagates a marker lookup failure after a successful presence check", async () => {
    const failure = new Error("relation disappeared or connection failed");
    mocks.limit.mockRejectedValue(failure);
    await expect(isAccountDeletionPending(USER)).rejects.toBe(failure);
  });
  it("does not cache the pre-feature result when the migration later commits", async () => {
    mocks.execute
      .mockResolvedValueOnce([{ marker_exists: false }])
      .mockResolvedValueOnce([{ migration_recorded: false }])
      .mockResolvedValueOnce([{ marker_exists: true }]);
    expect(await isAccountDeletionPending(USER)).toBe(false);
    mocks.limit.mockResolvedValue([{ id: USER }]);
    expect(await isAccountDeletionPending(USER)).toBe(true);
    expect(mocks.execute).toHaveBeenCalledTimes(3);
  });
  it("fails closed on unexpected empty metadata results", async () => {
    mocks.execute.mockResolvedValueOnce([{ marker_exists: false }]).mockResolvedValueOnce([]);
    await expect(isAccountDeletionPending(USER)).rejects.toThrow();
  });
});
