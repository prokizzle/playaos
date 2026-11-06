import { describe, expect, it } from "vitest";

import { financeScopeActor } from "./finance-event-scope";

const DELEGATE = { orgId: "org-1", profileId: "profile-1", role: "member" };

describe("financeScopeActor", () => {
  it("scopes a verified finance delegate as an organizer of their own org", () => {
    expect(financeScopeActor(DELEGATE, true)).toEqual({ ...DELEGATE, role: "admin" });
  });

  it("leaves a member without the finance gate unchanged", () => {
    expect(financeScopeActor(DELEGATE, false)).toBe(DELEGATE);
  });

  it("keeps an admin's own role", () => {
    const superAdmin = { ...DELEGATE, role: "super_admin" };
    expect(financeScopeActor(superAdmin, true)).toBe(superAdmin);
  });
});
