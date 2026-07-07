import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFindFirst, mockUpdateReturning } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
  mockUpdateReturning: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-1",
    userId: "admin-1",
    clerkUserId: "clerk-admin-1",
    role: "admin",
    email: "admin@example.com",
  }),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: {
        findFirst: mockFindFirst,
      },
    },
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => ({
          returning: mockUpdateReturning,
        })),
      })),
    })),
  },
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    adminProfiles: vi.fn(),
    adminAccounts: vi.fn(),
  },
}));

import { dbAdmin } from "@playa-os/db/client";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";

import { sendOrphanInvite } from "./send-orphan-invite";

const PROFILE_ID = "orphan-profile-1";

function resetMocks() {
  mockFindFirst.mockReset();
  mockUpdateReturning.mockReset();
  vi.mocked(dbAdmin.update).mockClear();
  vi.mocked(invalidate.adminProfiles).mockClear();
  vi.mocked(invalidate.adminAccounts).mockClear();
}

describe("sendOrphanInvite", () => {
  beforeEach(resetMocks);

  it("marks an orphan profile as invited and invalidates account caches", async () => {
    mockFindFirst.mockResolvedValue({ id: PROFILE_ID, invitedAt: null });
    mockUpdateReturning.mockResolvedValue([{ id: PROFILE_ID, invitedAt: "2026-05-23T00:00:00.000Z" }]);

    await expect(sendOrphanInvite(PROFILE_ID)).resolves.toEqual({ invited: true });

    expect(dbAdmin.update).toHaveBeenCalledOnce();
    expect(invalidate.adminProfiles).toHaveBeenCalledOnce();
    expect(invalidate.adminAccounts).toHaveBeenCalledOnce();
  });

  it("throws NotFoundError when the profile is not a matching orphan", async () => {
    mockFindFirst.mockResolvedValue(null);

    await expect(sendOrphanInvite(PROFILE_ID)).rejects.toThrow(NotFoundError);
    expect(dbAdmin.update).not.toHaveBeenCalled();
  });

  it("throws ValidationError when the orphan was already invited", async () => {
    mockFindFirst.mockResolvedValue({ id: PROFILE_ID, invitedAt: "2026-05-22T00:00:00.000Z" });

    await expect(sendOrphanInvite(PROFILE_ID)).rejects.toThrow(ValidationError);
    expect(dbAdmin.update).not.toHaveBeenCalled();
  });
});
