import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { defineAbilitiesFor, isSuperAdmin } from "./abilities";

// Arbitrary generators
const adminRoleValues = fc.constantFrom("super_admin", "finance", "operations", "membership", "scholarship");
const adminRolesArray = fc.array(adminRoleValues, { maxLength: 5 });
const isDeveloperArb = fc.boolean();

describe("defineAbilitiesFor — property-based", () => {
  it("super_admin in admin_roles always grants manage/all when role is admin", () => {
    fc.assert(
      fc.property(adminRolesArray, isDeveloperArb, (otherRoles, isDev) => {
        const roles = ["super_admin", ...otherRoles];
        const ability = defineAbilitiesFor("admin", roles, isDev);
        expect(ability.can("manage", "all")).toBe(true);
      }),
    );
  });

  it("isDeveloper always grants manage/all when role is admin", () => {
    fc.assert(
      fc.property(adminRolesArray, (roles) => {
        const ability = defineAbilitiesFor("admin", roles, true);
        expect(ability.can("manage", "all")).toBe(true);
      }),
    );
  });

  it("non-admin roles never get manage permissions regardless of admin_roles", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("applicant", "member"),
        adminRolesArray,
        isDeveloperArb,
        (role, adminRoles, isDev) => {
          const ability = defineAbilitiesFor(role, adminRoles, isDev);
          expect(ability.can("manage", "all")).toBe(false);
          expect(ability.can("manage", "Settings")).toBe(false);
          expect(ability.can("manage", "Payment")).toBe(false);
        },
      ),
    );
  });

  it("unknown roles get no permissions at all", () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 20 }).filter((s) => !["applicant", "member", "admin"].includes(s)),
        adminRolesArray,
        isDeveloperArb,
        (unknownRole, adminRoles, isDev) => {
          const ability = defineAbilitiesFor(unknownRole, adminRoles, isDev);
          expect(ability.can("read", "Member")).toBe(false);
          expect(ability.can("manage", "all")).toBe(false);
        },
      ),
    );
  });

  it("admin without super_admin never gets manage/all (unless isDeveloper)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom("finance", "operations", "membership", "scholarship"), { maxLength: 4 }),
        (roles) => {
          const ability = defineAbilitiesFor("admin", roles, false);
          expect(ability.can("manage", "all")).toBe(false);
        },
      ),
    );
  });

  it("admin always has read/all regardless of admin_roles", () => {
    fc.assert(
      fc.property(adminRolesArray, isDeveloperArb, (roles, isDev) => {
        const ability = defineAbilitiesFor("admin", roles, isDev);
        expect(ability.can("read", "Payment")).toBe(true);
        expect(ability.can("read", "Settings")).toBe(true);
        expect(ability.can("read", "Member")).toBe(true);
      }),
    );
  });

  it("members can read Member but never manage anything", () => {
    fc.assert(
      fc.property(adminRolesArray, isDeveloperArb, (roles, isDev) => {
        const ability = defineAbilitiesFor("member", roles, isDev);
        expect(ability.can("read", "Member")).toBe(true);
        expect(ability.can("manage", "Member")).toBe(false);
        expect(ability.can("read", "Payment")).toBe(false);
      }),
    );
  });
});

describe("isSuperAdmin — property-based", () => {
  it("returns true when super_admin is in array regardless of other entries", () => {
    fc.assert(
      fc.property(adminRolesArray, isDeveloperArb, (otherRoles, isDev) => {
        expect(isSuperAdmin(["super_admin", ...otherRoles], isDev)).toBe(true);
      }),
    );
  });

  it("returns true when isDeveloper is true regardless of admin_roles", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom("finance", "operations", "membership", "scholarship"), { maxLength: 4 }),
        (roles) => {
          expect(isSuperAdmin(roles, true)).toBe(true);
        },
      ),
    );
  });

  it("returns false when no super_admin and not developer", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom("finance", "operations", "membership", "scholarship"), { maxLength: 4 }),
        (roles) => {
          expect(isSuperAdmin(roles, false)).toBe(false);
        },
      ),
    );
  });
});

describe("defineAbilitiesFor — permission matrix", () => {
  const subjects = [
    "Payment",
    "Budget",
    "Scholarship",
    "Shift",
    "Inventory",
    "Shelter",
    "Member",
    "Application",
    "Document",
    "Email",
    "Settings",
  ] as const;

  const roleGrants: Record<string, readonly (typeof subjects)[number][]> = {
    finance: ["Payment", "Budget", "Scholarship"],
    operations: ["Shift", "Inventory", "Shelter"],
    membership: ["Member", "Application", "Document", "Email"],
    scholarship: ["Scholarship"],
  };

  it("each admin_role grants manage only for its subjects", () => {
    for (const [adminRole, grantedSubjects] of Object.entries(roleGrants)) {
      const ability = defineAbilitiesFor("admin", [adminRole], false);
      for (const subject of subjects) {
        const expected = grantedSubjects.includes(subject);
        expect(ability.can("manage", subject)).toBe(expected);
      }
    }
  });

  it("combined roles are additive — union of all granted subjects", () => {
    fc.assert(
      fc.property(
        fc.subarray(["finance", "operations", "membership", "scholarship"] as const, { minLength: 1 }),
        (roles) => {
          const ability = defineAbilitiesFor("admin", [...roles], false);
          const expectedSubjects = new Set(roles.flatMap((r) => roleGrants[r]));
          for (const subject of subjects) {
            expect(ability.can("manage", subject)).toBe(expectedSubjects.has(subject));
          }
        },
      ),
    );
  });
});

describe("defineAbilitiesFor — edge cases", () => {
  it("handles empty admin_roles array", () => {
    const ability = defineAbilitiesFor("admin", []);
    expect(ability.can("read", "all")).toBe(true);
    expect(ability.can("manage", "all")).toBe(false);
  });

  it("handles duplicate entries in admin_roles", () => {
    const ability = defineAbilitiesFor("admin", ["finance", "finance", "finance"]);
    expect(ability.can("manage", "Payment")).toBe(true);
    expect(ability.can("manage", "Shift")).toBe(false);
  });

  it("handles unknown strings in admin_roles gracefully", () => {
    const ability = defineAbilitiesFor("admin", ["unknown_role", "another_thing"]);
    expect(ability.can("read", "all")).toBe(true);
    expect(ability.can("manage", "all")).toBe(false);
    expect(ability.can("manage", "Payment")).toBe(false);
  });

  it("migration equivalence: old super_admin role → new admin + admin_roles", () => {
    // The new model (admin + super_admin admin_role) should give identical
    // permissions to what a top-level super_admin role would have
    const newModelAbility = defineAbilitiesFor("admin", ["super_admin"]);
    expect(newModelAbility.can("manage", "all")).toBe(true);
    expect(newModelAbility.can("manage", "Settings")).toBe(true);
    expect(newModelAbility.can("manage", "Payment")).toBe(true);
    expect(newModelAbility.can("manage", "Member")).toBe(true);
    expect(newModelAbility.can("manage", "Shift")).toBe(true);
  });

  it("empty string role gets no permissions", () => {
    const ability = defineAbilitiesFor("", []);
    expect(ability.can("read", "Member")).toBe(false);
    expect(ability.can("manage", "all")).toBe(false);
  });
});
