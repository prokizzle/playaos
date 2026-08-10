import { beforeEach, describe, expect, it, vi } from "vitest";

const { decodePublicId, encodePublicId, findFirst } = vi.hoisted(() => ({
  decodePublicId: vi.fn(),
  encodePublicId: vi.fn(),
  findFirst: vi.fn(),
}));

vi.mock("@playa-os/db", () => ({
  decodePublicId,
  encodePublicId,
  shiftSharePath: (h: string) => `/s/${h}`,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { shifts: { findFirst: (...args: unknown[]) => findFirst(...args) } },
  },
}));

import { adminShiftFocusPath, getShiftSharePath, resolveShiftShareHash } from "./share";

describe("shift share (PLA-346)", () => {
  beforeEach(() => {
    decodePublicId.mockReset();
    encodePublicId.mockReset();
    findFirst.mockReset();
  });

  it("resolveShiftShareHash decodes then looks up public_code", async () => {
    decodePublicId.mockResolvedValueOnce(42n);
    findFirst.mockResolvedValueOnce({ id: "shift-uuid", orgId: "org-1" });
    await expect(resolveShiftShareHash("yg6aD1")).resolves.toEqual({
      shiftId: "shift-uuid",
      orgId: "org-1",
    });
    expect(decodePublicId).toHaveBeenCalledWith("yg6aD1");
  });

  it("resolveShiftShareHash returns null for bad hash", async () => {
    decodePublicId.mockResolvedValueOnce(null);
    await expect(resolveShiftShareHash("nope")).resolves.toBeNull();
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("getShiftSharePath encodes public_code", async () => {
    findFirst.mockResolvedValueOnce({ publicCode: 7n });
    encodePublicId.mockResolvedValueOnce("abcXYZ");
    await expect(getShiftSharePath("org-1", "shift-1")).resolves.toBe("/s/abcXYZ");
  });

  it("adminShiftFocusPath builds query deep link", () => {
    expect(adminShiftFocusPath("sid")).toBe("/admin/shifts?focus=sid");
  });
});
