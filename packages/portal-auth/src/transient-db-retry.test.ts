import { DrizzleQueryError } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockLogError } = vi.hoisted(() => ({ mockLogError: vi.fn() }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: mockLogError }));

import {
  isTransientDatabaseError,
  isTransientDbConnectionError,
  shouldAbortJobOnTransientDbError,
  withTransientDbRetry,
} from "./transient-db-retry";

describe("isTransientDbConnectionError", () => {
  it("matches the Supabase auth-connection closure seen in Sentry", () => {
    expect(
      isTransientDbConnectionError(new Error("Failed to connect to database: {:error, :db_connection_closed_in_auth}")),
    ).toBe(true);
  });

  it("ignores non-transient database errors", () => {
    expect(isTransientDbConnectionError(new Error('relation "profiles" does not exist'))).toBe(false);
  });
});

describe("withTransientDbRetry", () => {
  it("retries once for transient connection failures", async () => {
    const run = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("Failed to connect to database: {:error, :db_connection_closed_in_auth}"))
      .mockResolvedValueOnce("ok");

    await expect(withTransientDbRetry(run)).resolves.toBe("ok");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("does not retry unrelated failures", async () => {
    const run = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('relation "profiles" does not exist'));

    await expect(withTransientDbRetry(run)).rejects.toThrow('relation "profiles" does not exist');
    expect(run).toHaveBeenCalledTimes(1);
  });
});

/**
 * The matcher runs against whatever the driver threw, and postgres-js does not always throw an
 * Error — so the non-Error shapes matter as much as the message list itself.
 */
describe("isTransientDbConnectionError message extraction", () => {
  it.each([
    "db_connection_closed",
    "failed to connect to database",
    "connection terminated unexpectedly",
    "connection closed",
    "terminating connection",
  ])("matches the %s fragment", (fragment) => {
    expect(isTransientDbConnectionError(new Error(`Postgres: ${fragment.toUpperCase()} while querying`))).toBe(true);
  });

  it("reads message off a plain object, which the driver can throw instead of an Error", () => {
    expect(isTransientDbConnectionError({ message: "connection terminated unexpectedly" })).toBe(true);
  });

  it("treats an object whose message is not a string as non-transient", () => {
    expect(isTransientDbConnectionError({ message: { nested: "connection closed" } })).toBe(false);
  });

  it.each([null, undefined, "connection closed", 42])("treats the non-object %o as non-transient", (value) => {
    // A bare string is deliberately NOT matched: only Error-like values carry a driver message,
    // and matching loose strings would retry on unrelated throws.
    expect(isTransientDbConnectionError(value)).toBe(false);
  });
});

describe("isTransientDatabaseError", () => {
  it("matches statement timeout and PostgREST schema-cache failures", () => {
    expect(isTransientDatabaseError({ code: "57014", message: "canceling statement due to statement timeout" })).toBe(
      true,
    );
    expect(
      isTransientDatabaseError({ code: "PGRST002", message: "Could not query the database for the schema cache" }),
    ).toBe(true);
  });

  it("walks Error.cause for nested driver codes", () => {
    const err = new Error("query failed");
    (err as Error & { cause: { code: string } }).cause = { code: "57014" };
    expect(isTransientDatabaseError(err)).toBe(true);
  });

  it("ignores application-level Postgres codes", () => {
    expect(isTransientDatabaseError({ code: "23505" })).toBe(false);
    expect(isTransientDatabaseError(new Error("duplicate key"))).toBe(false);
  });
});

describe("shouldAbortJobOnTransientDbError", () => {
  it("is true for coded outages and connection drops", () => {
    expect(shouldAbortJobOnTransientDbError({ code: "PGRST002" })).toBe(true);
    expect(shouldAbortJobOnTransientDbError(new Error("connection terminated unexpectedly"))).toBe(true);
  });

  it.each(["CONNECTION_STALLED", "CONNECTION_CLOSED"])("is true for a Drizzle-wrapped %s", (code) => {
    const cause = Object.assign(new Error(`write ${code} localhost:5432`), { code });
    expect(shouldAbortJobOnTransientDbError(new DrizzleQueryError("select 1", [], cause))).toBe(true);
  });

  it("is false for ordinary application errors", () => {
    expect(shouldAbortJobOnTransientDbError(new Error('relation "profiles" does not exist'))).toBe(false);
  });
});

describe("withTransientDbRetry on a lost database connection", () => {
  /** The shape callers see: Drizzle wraps the driver's error, which has the code. */
  function driverError(code: string) {
    return new DrizzleQueryError("select 1", [], Object.assign(new Error(`write ${code} localhost:5432`), { code }));
  }

  beforeEach(() => {
    mockLogError.mockReset();
  });

  it.each(["CONNECTION_STALLED", "CONNECTION_CLOSED"])("retries once on %s", async (code) => {
    const run = vi.fn<() => Promise<string>>().mockRejectedValueOnce(driverError(code)).mockResolvedValueOnce("ok");

    await expect(withTransientDbRetry(run)).resolves.toBe("ok");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("logs a stall even when the retry hides it from the user", async () => {
    const stall = driverError("CONNECTION_STALLED");
    const run = vi.fn<() => Promise<string>>().mockRejectedValueOnce(stall).mockResolvedValueOnce("ok");

    await withTransientDbRetry(run);
    expect(mockLogError).toHaveBeenCalledExactlyOnceWith(stall.cause, { action: "db.connection_stalled" });
  });

  it("surfaces the second stall", async () => {
    const run = vi.fn<() => Promise<string>>().mockRejectedValue(driverError("CONNECTION_STALLED"));

    await expect(withTransientDbRetry(run)).rejects.toMatchObject({ cause: { code: "CONNECTION_STALLED" } });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("does not retry other driver errors", async () => {
    const run = vi.fn<() => Promise<string>>().mockRejectedValue(driverError("CONNECTION_ENDED"));

    await expect(withTransientDbRetry(run)).rejects.toThrow();
    expect(run).toHaveBeenCalledTimes(1);
    expect(mockLogError).not.toHaveBeenCalled();
  });
});

describe("withTransientDbRetry exhaustion", () => {
  it("retries exactly once and surfaces the second failure", async () => {
    const transient = new Error("connection terminated unexpectedly");
    const run = vi.fn<() => Promise<string>>().mockRejectedValue(transient);

    await expect(withTransientDbRetry(run)).rejects.toThrow("connection terminated unexpectedly");
    // Two attempts total — the retry must not loop.
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("does not call run again when the first attempt succeeds", async () => {
    const run = vi.fn<() => Promise<string>>().mockResolvedValue("ok");

    await expect(withTransientDbRetry(run)).resolves.toBe("ok");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("propagates a non-transient failure raised by the retry itself", async () => {
    const run = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("connection closed"))
      .mockRejectedValueOnce(new Error('relation "profiles" does not exist'));

    await expect(withTransientDbRetry(run)).rejects.toThrow('relation "profiles" does not exist');
    expect(run).toHaveBeenCalledTimes(2);
  });
});
