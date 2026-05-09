import { vi } from "vitest";

export const requireAdminContext = vi.fn().mockResolvedValue({
  orgId: "org-1",
  profileId: "admin-1",
  userId: "admin-1",
  clerkUserId: "clerk-admin-1",
  clerkOrgId: "clerk-org-1",
  role: "admin",
  email: "admin@test.com",
});

export const requireOrgContext = vi.fn().mockResolvedValue({
  orgId: "org-1",
  profileId: "admin-1",
  userId: "admin-1",
  clerkUserId: "clerk-admin-1",
  clerkOrgId: "clerk-org-1",
  role: "admin",
  email: "admin@test.com",
});
