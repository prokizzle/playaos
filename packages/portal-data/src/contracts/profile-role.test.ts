import { describe, expect, it } from "vitest";

import { isAdminRole, isValidProfileRole, PROFILE_ROLES } from "./profile-role";

describe("Profile Role Contract", () => {
  describe("PROFILE_ROLES", () => {
    it("contains only the assignable roles (excludes applicant)", () => {
      expect(PROFILE_ROLES).toEqual(["member", "admin", "super_admin"]);
    });
  });

  describe("isAdminRole", () => {
    it("is true for admin and super_admin", () => {
      expect(isAdminRole("admin")).toBe(true);
      expect(isAdminRole("super_admin")).toBe(true);
    });

    it("is false for member, applicant, and unknown values", () => {
      expect(isAdminRole("member")).toBe(false);
      expect(isAdminRole("applicant")).toBe(false);
      expect(isAdminRole("owner")).toBe(false);
    });

    it("is false for null/undefined", () => {
      expect(isAdminRole(null)).toBe(false);
      expect(isAdminRole(undefined)).toBe(false);
    });
  });

  describe("isValidProfileRole", () => {
    it("accepts every assignable role", () => {
      for (const role of PROFILE_ROLES) {
        expect(isValidProfileRole(role)).toBe(true);
      }
    });

    it("rejects applicant and unknown strings", () => {
      expect(isValidProfileRole("applicant")).toBe(false);
      expect(isValidProfileRole("owner")).toBe(false);
      expect(isValidProfileRole("")).toBe(false);
    });
  });
});
