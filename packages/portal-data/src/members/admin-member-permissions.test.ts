import { describe, expect, it } from "vitest";

import {
  assertAdminMemberTransition,
  authorizeMemberPrivilegeChange,
  requireFullAdmin,
} from "./admin-member-permissions";
import { adminMemberOperationSchema } from "./admin-operations-schema";

const admin = { role: "admin", status: "active", adminRoles: [], isDeveloper: false };
const member = { ...admin, role: "member" };
const superAdmin = { ...admin, adminRoles: ["super_admin"] };
describe("admin member privilege boundaries", () => {
  it("requires current active full-admin membership", () => {
    expect(() => requireFullAdmin(member)).toThrow();
    expect(() => requireFullAdmin({ ...admin, status: "inactive" })).toThrow();
    expect(() => requireFullAdmin(admin)).not.toThrow();
  });
  it("requires explicit super capability for grants and revocations", () => {
    for (const role of ["admin", "super_admin"]) {
      expect(() => authorizeMemberPrivilegeChange(admin, member, { action: "role", role })).toThrow();
      expect(() =>
        authorizeMemberPrivilegeChange({ ...admin, role: "super_admin" }, member, { action: "role", role }),
      ).toThrow();
      expect(() => authorizeMemberPrivilegeChange(superAdmin, member, { action: "role", role })).not.toThrow();
    }
    expect(() => authorizeMemberPrivilegeChange(admin, admin, { action: "role", role: "member" })).toThrow();
    expect(() =>
      authorizeMemberPrivilegeChange(admin, superAdmin, { action: "admin_roles", adminRoles: [] }),
    ).toThrow();
    expect(() =>
      authorizeMemberPrivilegeChange(admin, member, { action: "admin_roles", adminRoles: ["super_admin"] }),
    ).toThrow();
    expect(() =>
      authorizeMemberPrivilegeChange({ ...admin, isDeveloper: true }, superAdmin, {
        action: "admin_roles",
        adminRoles: [],
      }),
    ).not.toThrow();
  });
  it("blocks removing protected access by deleting or deactivating", () => {
    for (const action of ["delete", "status"])
      expect(() => authorizeMemberPrivilegeChange(admin, superAdmin, { action })).toThrow();
  });
  it("retains the named WAF lifecycle without arbitrary status jumps", () => {
    expect(() => assertAdminMemberTransition("active", "inactive")).not.toThrow();
    expect(() => assertAdminMemberTransition("registered", "active")).not.toThrow();
    expect(() => assertAdminMemberTransition("rejected", "active")).toThrow();
    expect(() => assertAdminMemberTransition("active", "registered")).toThrow();
  });
  it("rejects privilege and attendance injection through the general profile operation", () => {
    const base = { action: "profile", profileId: "11111111-1111-4111-8111-111111111111" };
    expect(adminMemberOperationSchema.safeParse({ ...base, profile: { role: "admin" } }).success).toBe(false);
    expect(
      adminMemberOperationSchema.safeParse({ ...base, campYear: { attendanceResponse: "attending" } }).success,
    ).toBe(false);
    expect(adminMemberOperationSchema.safeParse({ ...base, orgId: "other" }).success).toBe(false);
  });
});
