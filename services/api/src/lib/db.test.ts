import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockExecute, mockLogError } = vi.hoisted(() => ({
  mockExecute: vi.fn(),
  mockLogError: vi.fn(),
}));

vi.mock("./logger", () => ({ logger: { error: mockLogError } }));

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    execute: (...args: unknown[]) => mockExecute(...args),
  },
}));

import { checkDbConnection } from "./db";

describe("checkDbConnection", () => {
  beforeEach(() => {
    mockExecute.mockReset();
    mockLogError.mockReset();
  });

  it("returns true when SELECT 1 succeeds", async () => {
    mockExecute.mockResolvedValue(undefined);
    await expect(checkDbConnection()).resolves.toBe(true);
    expect(mockExecute).toHaveBeenCalledOnce();
  });

  it("returns false when the pool errors", async () => {
    mockExecute.mockRejectedValue(new Error("ECONNREFUSED"));
    await expect(checkDbConnection()).resolves.toBe(false);
  });

  it("logs the database error code and message when the check fails", async () => {
    const err = Object.assign(new Error("(EAUTHQUERY) authentication query failed"), { code: "XX000" });
    mockExecute.mockRejectedValue(err);
    await checkDbConnection();
    expect(mockLogError).toHaveBeenCalledWith({
      level: "error",
      event: "db_health_check_failed",
      code: "XX000",
      message: "(EAUTHQUERY) authentication query failed",
    });
  });

  it("logs a non-Error rejection without throwing", async () => {
    mockExecute.mockRejectedValue("socket closed");
    await expect(checkDbConnection()).resolves.toBe(false);
    expect(mockLogError).toHaveBeenCalledWith({
      level: "error",
      event: "db_health_check_failed",
      code: undefined,
      message: "socket closed",
    });
  });

  it("logs code and message from a plain-object rejection", async () => {
    mockExecute.mockRejectedValue({ code: "EAUTHQUERY", message: "auth query timed out" });
    await expect(checkDbConnection()).resolves.toBe(false);
    expect(mockLogError).toHaveBeenCalledWith({
      level: "error",
      event: "db_health_check_failed",
      code: "EAUTHQUERY",
      message: "auth query timed out",
    });
  });

  it("does not log when the check succeeds", async () => {
    mockExecute.mockResolvedValue(undefined);
    await checkDbConnection();
    expect(mockLogError).not.toHaveBeenCalled();
  });
});
