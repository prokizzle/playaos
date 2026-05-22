import { describe, expect, it } from "vitest";

import { ALL_ADMIN_ROLES, KNOWN_ADMIN_ROLES, normalizeAdminRoles } from "./admin-roles";

describe("admin-roles", () => {
  describe("KNOWN_ADMIN_ROLES + ALL_ADMIN_ROLES", () => {
    it("contains the four canonical roles", () => {
      expect([...KNOWN_ADMIN_ROLES].sort()).toEqual(["finance", "membership", "operations", "scholarship"]);
    });

    it("ALL_ADMIN_ROLES matches the set", () => {
      expect([...ALL_ADMIN_ROLES].sort()).toEqual([...KNOWN_ADMIN_ROLES].sort());
    });
  });

  describe("normalizeAdminRoles", () => {
    it("returns [] when input is not an array", () => {
      expect(normalizeAdminRoles(null)).toEqual([]);
      expect(normalizeAdminRoles(undefined)).toEqual([]);
      expect(normalizeAdminRoles("finance")).toEqual([]);
      expect(normalizeAdminRoles({ finance: true })).toEqual([]);
    });

    it("filters out non-string entries", () => {
      expect(normalizeAdminRoles(["finance", 42, null, "operations"])).toEqual(["finance", "operations"]);
    });

    it("trims whitespace", () => {
      expect(normalizeAdminRoles(["  finance  ", "membership"])).toEqual(["finance", "membership"]);
    });

    it("drops unknown roles", () => {
      expect(normalizeAdminRoles(["finance", "supreme-leader", "operations"])).toEqual(["finance", "operations"]);
    });

    it("drops legacy empty-string sentinel (regression — V10)", () => {
      expect(normalizeAdminRoles([""])).toEqual([]);
      expect(normalizeAdminRoles(["", "finance"])).toEqual(["finance"]);
    });

    it("returns all four canonical roles when given the canonical set", () => {
      expect(normalizeAdminRoles(["finance", "operations", "membership", "scholarship"]).sort()).toEqual([
        "finance",
        "membership",
        "operations",
        "scholarship",
      ]);
    });
  });
});
