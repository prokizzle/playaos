import { describe, expect, it } from "vitest";

import { isAdminRole } from "./admin-role";

describe("isAdminRole", () => {
  it("accepts admin roles", () => {
    expect(isAdminRole("admin")).toBe(true);
    expect(isAdminRole("super_admin")).toBe(true);
  });

  it("rejects non-admin roles and empty values", () => {
    expect(isAdminRole("member")).toBe(false);
    expect(isAdminRole(null)).toBe(false);
    expect(isAdminRole(undefined)).toBe(false);
  });
});
