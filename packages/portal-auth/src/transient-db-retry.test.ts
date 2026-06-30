import { describe, expect, it, vi } from "vitest";

import { isTransientDbConnectionError, withTransientDbRetry } from "./transient-db-retry";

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
