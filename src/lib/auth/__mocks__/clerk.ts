import { vi } from "vitest";

export const requireAdminContext = vi.fn().mockResolvedValue({
  orgId: "org-1",
  profileId: "admin-1",
  userId: "admin-1",
  supabaseUserId: "supabase-admin-1",
  clerkUserId: "",
  clerkOrgId: "",
  role: "admin",
  email: "admin@test.com",
});

export const requireOrgContext = vi.fn().mockResolvedValue({
  orgId: "org-1",
  profileId: "admin-1",
  userId: "admin-1",
  supabaseUserId: "supabase-admin-1",
  clerkUserId: "",
  clerkOrgId: "",
  role: "admin",
  email: "admin@test.com",
});
