import { beforeEach, describe, expect, it, vi } from "vitest";

const mockTransaction = vi.hoisted(() => vi.fn());
const mockTxExecute = vi.hoisted(() => vi.fn());

vi.mock("./client", () => ({
  dbAdmin: {
    transaction: mockTransaction,
  },
}));

import { runWithOrgLock } from "./org-lock";

describe("runWithOrgLock", () => {
  beforeEach(() => {
    mockTransaction.mockReset();
    mockTxExecute.mockReset();
  });

  it("throws when the org row is missing after FOR UPDATE", async () => {
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      mockTxExecute.mockResolvedValue([]);
      return fn({ execute: mockTxExecute });
    });

    await expect(runWithOrgLock("missing-org", async () => "nope")).rejects.toThrow(
      "Organization not found: missing-org",
    );
  });

  it("passes the transaction handle to the action and returns its result", async () => {
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      mockTxExecute.mockResolvedValue([{ id: "org-1" }]);
      return fn({ execute: mockTxExecute });
    });

    const result = await runWithOrgLock("org-1", async (tx) => ({ sawTx: Boolean(tx) }));

    expect(result).toEqual({ sawTx: true });
    expect(mockTxExecute).toHaveBeenCalledOnce();
  });
});
