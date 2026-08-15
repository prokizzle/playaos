import { describe, expect, it } from "vitest";

import { resolveRvAddonFeePayerUserId, shouldMigrateRvAddonFeeOnOwnershipTransfer } from "./shelters";

describe("resolveRvAddonFeePayerUserId", () => {
  it("prefers rvDuesPayerUserId when set", () => {
    expect(resolveRvAddonFeePayerUserId("owner-1", "payer-2")).toBe("payer-2");
  });

  it("falls back to owner when dues payer is unset", () => {
    expect(resolveRvAddonFeePayerUserId("owner-1", null)).toBe("owner-1");
  });

  it("returns null when both are unset", () => {
    expect(resolveRvAddonFeePayerUserId(null, null)).toBeNull();
  });
});

describe("shouldMigrateRvAddonFeeOnOwnershipTransfer", () => {
  it("migrates when the old owner paid their own dues", () => {
    expect(shouldMigrateRvAddonFeeOnOwnershipTransfer("owner-1", null)).toBe(true);
    expect(shouldMigrateRvAddonFeeOnOwnershipTransfer("owner-1", "owner-1")).toBe(true);
  });

  it("does not migrate when a third party pays RV dues", () => {
    expect(shouldMigrateRvAddonFeeOnOwnershipTransfer("owner-1", "payer-2")).toBe(false);
  });
});
