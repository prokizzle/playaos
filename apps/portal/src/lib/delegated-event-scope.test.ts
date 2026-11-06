import { describe, expect, it } from "vitest";

import { delegatedScopeActor } from "./delegated-event-scope";

const DELEGATE = { orgId: "org-1", profileId: "profile-1", role: "member" };

describe("delegatedScopeActor", () => {
  it("scopes a delegate verified by the surface's gate as an organizer of their own org", () => {
    expect(delegatedScopeActor(DELEGATE, true)).toEqual({ ...DELEGATE, role: "admin" });
  });

  it("leaves an unverified member unchanged", () => {
    expect(delegatedScopeActor(DELEGATE, false)).toBe(DELEGATE);
  });

  it("keeps an admin's own role", () => {
    const superAdmin = { ...DELEGATE, role: "super_admin" };
    expect(delegatedScopeActor(superAdmin, true)).toBe(superAdmin);
  });
});
