import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockExecute } = vi.hoisted(() => ({
  mockExecute: vi.fn(),
}));

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    execute: (...args: unknown[]) => mockExecute(...args),
  },
}));

import { checkDbConnection } from "./db";

describe("checkDbConnection", () => {
  beforeEach(() => {
    mockExecute.mockReset();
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
});
