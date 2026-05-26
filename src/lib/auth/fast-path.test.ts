import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockProfileFindFirst } = vi.hoisted(() => ({
  mockProfileFindFirst: vi.fn(),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      profiles: { findFirst: mockProfileFindFirst },
    },
  },
}));

import { getSignedInAuthRedirect } from "./fast-path";
import type { PlatformUser } from "./platform";

const user: PlatformUser = {
  id: "supabase-user-1",
  email: "member@example.com",
  firstName: "Member",
  lastName: "User",
};

const org = {
  id: "org-1",
  slug: "waffles",
  name: "Waffles",
  features: null,
};

describe("getSignedInAuthRedirect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null when there is no signed-in user", async () => {
    await expect(getSignedInAuthRedirect(null, org)).resolves.toBeNull();
    expect(mockProfileFindFirst).not.toHaveBeenCalled();
  });

  it("keeps platform-host users on the platform org picker", async () => {
    await expect(getSignedInAuthRedirect(user, null)).resolves.toBe("/orgs");
    expect(mockProfileFindFirst).not.toHaveBeenCalled();
  });

  it("routes portal admins to the root app dashboard handoff", async () => {
    mockProfileFindFirst.mockResolvedValueOnce({ role: "admin", status: "active" });

    await expect(getSignedInAuthRedirect(user, org)).resolves.toBe("/dashboard");
  });

  it("routes active portal members to the root app dashboard handoff", async () => {
    mockProfileFindFirst.mockResolvedValueOnce({ role: "member", status: "active" });

    await expect(getSignedInAuthRedirect(user, org)).resolves.toBe("/dashboard");
  });

  it("falls back to unclaimed invite profiles by email", async () => {
    mockProfileFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ role: "member", status: "active", supabaseUserId: null });

    await expect(getSignedInAuthRedirect(user, org)).resolves.toBe("/dashboard");
    expect(mockProfileFindFirst).toHaveBeenCalledTimes(2);
  });

  it("routes portal users without a profile to the application flow", async () => {
    mockProfileFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    await expect(getSignedInAuthRedirect(user, org)).resolves.toBe("/apply");
  });
});
