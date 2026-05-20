import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";

const mockFindFirst = vi.hoisted(() => vi.fn().mockResolvedValue(null)); // slug not taken
const mockInsertReturning = vi.hoisted(() => vi.fn().mockResolvedValue([{ id: "org-1", slug: "waffles" }]));
const mockCountWhere = vi.hoisted(() => vi.fn().mockResolvedValue([{ count: 0 }]));
const mockAuth = vi.hoisted(() => vi.fn().mockResolvedValue({ userId: "clerk-user-1" }));
const mockCurrentUser = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    emailAddresses: [{ emailAddress: "owner@example.com" }],
    firstName: "Test",
    lastName: "Owner",
  }),
);
const mockCreateOrganization = vi.hoisted(() => vi.fn().mockResolvedValue({ id: "clerk-org-1" }));
const mockCreateOrgInvitation = vi.hoisted(() => vi.fn().mockResolvedValue({}));
const mockDeleteOrganization = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockDeleteWhere = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockSeedOrgAbilities = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockProfileOnConflict = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("@clerk/nextjs/server", () => ({
  auth: mockAuth,
  currentUser: mockCurrentUser,
  clerkClient: vi.fn().mockResolvedValue({
    organizations: {
      createOrganization: mockCreateOrganization,
      createOrganizationInvitation: mockCreateOrgInvitation,
      deleteOrganization: mockDeleteOrganization,
    },
  }),
}));

vi.mock("@playa-os/db", () => ({
  PLANS: { free: { maxCamps: 1 } },
  db: {
    query: { organizations: { findFirst: mockFindFirst } },
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        returning: mockInsertReturning,
        onConflictDoNothing: mockProfileOnConflict,
      })),
    })),
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: mockCountWhere,
      })),
    })),
    delete: vi.fn(() => ({
      where: mockDeleteWhere,
    })),
  },
  // Mock insertOrgSchema such that .pick().extend(ext) routes through the
  // real zod constraints the action passes in. Without this the test bypasses
  // validation (preset enum, slug regex) entirely.
  insertOrgSchema: {
    pick: () => ({
      extend: (ext: Record<string, z.ZodTypeAny>) => z.object(ext),
    }),
  },
  organizations: {},
  profiles: {},
}));

vi.mock("@playa-os/casl", () => ({
  buildPresetFeatures: vi.fn().mockReturnValue({ rules: [] }),
  seedOrgAbilities: mockSeedOrgAbilities,
}));

import { createOrg } from "./actions";

function validFormData(overrides?: Record<string, string>): FormData {
  const fd = new FormData();
  fd.set("name", "Waffles Camp");
  fd.set("slug", "waffles");
  fd.set("preset", "theme_camp");
  if (overrides) {
    for (const [k, v] of Object.entries(overrides)) fd.set(k, v);
  }
  return fd;
}

describe("createOrg", () => {
  beforeEach(() => vi.clearAllMocks());

  it("creates org and returns slug on success", async () => {
    const result = await createOrg(validFormData());
    expect(result).toEqual({ success: true, slug: "waffles" });
  });

  it("rejects reserved slugs", async () => {
    const result = await createOrg(validFormData({ slug: "app" }));
    expect(result.success).toBe(false);
  });

  it("returns error when slug is already taken", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "existing-org" });
    const result = await createOrg(validFormData());
    expect(result.success).toBe(false);
  });

  it("returns error for invalid schema", async () => {
    const result = await createOrg(validFormData({ name: "X" }));
    expect(result.success).toBe(false);
  });

  it("rejects when user already owns max orgs for plan", async () => {
    mockFindFirst.mockResolvedValueOnce(null);
    mockCountWhere.mockResolvedValueOnce([{ count: 1 }]);

    const result = await createOrg(validFormData({ slug: "another" }));
    expect(result.success).toBe(false);
  });

  // --- New tests for missing branches ---

  it("returns error when not authenticated (no userId)", async () => {
    mockAuth.mockResolvedValueOnce({ userId: null });
    const result = await createOrg(validFormData());
    expect(result).toEqual({ success: false, error: "Not authenticated" });
  });

  it("returns error for invalid slug format (uppercase)", async () => {
    const result = await createOrg(validFormData({ slug: "Bad-Slug!" }));
    expect(result.success).toBe(false);
  });

  it("returns error for invalid preset value", async () => {
    const result = await createOrg(validFormData({ preset: "invalid_preset" }));
    expect(result.success).toBe(false);
  });

  it("maps admin invite role to Clerk's org:admin", async () => {
    const fd = validFormData();
    fd.set("invites", JSON.stringify([{ email: "friend@example.com", role: "admin" }]));

    const result = await createOrg(fd);
    expect(result).toEqual({ success: true, slug: "waffles" });
    expect(mockCreateOrgInvitation).toHaveBeenCalledWith({
      organizationId: "clerk-org-1",
      emailAddress: "friend@example.com",
      role: "org:admin",
    });
  });

  it("maps super_admin invite role to Clerk's org:admin", async () => {
    const fd = validFormData();
    fd.set("invites", JSON.stringify([{ email: "sa@example.com", role: "super_admin" }]));

    const result = await createOrg(fd);
    expect(result).toEqual({ success: true, slug: "waffles" });
    expect(mockCreateOrgInvitation).toHaveBeenCalledWith({
      organizationId: "clerk-org-1",
      emailAddress: "sa@example.com",
      role: "org:admin",
    });
  });

  it("ignores malformed JSON invites", async () => {
    const fd = validFormData();
    fd.set("invites", "not-valid-json{{{");

    const result = await createOrg(fd);
    expect(result).toEqual({ success: true, slug: "waffles" });
    expect(mockCreateOrgInvitation).not.toHaveBeenCalled();
  });

  it("ignores non-array invites JSON", async () => {
    const fd = validFormData();
    fd.set("invites", JSON.stringify({ email: "test@test.com", role: "admin" }));

    const result = await createOrg(fd);
    expect(result).toEqual({ success: true, slug: "waffles" });
    expect(mockCreateOrgInvitation).not.toHaveBeenCalled();
  });

  it("skips invalid invite entries in the array", async () => {
    const fd = validFormData();
    fd.set(
      "invites",
      JSON.stringify([
        { email: "not-an-email", role: "admin" },
        { email: "valid@example.com", role: "admin" },
      ]),
    );

    const result = await createOrg(fd);
    expect(result).toEqual({ success: true, slug: "waffles" });
    // Only the valid invite should be sent
    expect(mockCreateOrgInvitation).toHaveBeenCalledTimes(1);
    expect(mockCreateOrgInvitation).toHaveBeenCalledWith(
      expect.objectContaining({ emailAddress: "valid@example.com" }),
    );
  });

  it("continues when an org invitation fails (best-effort)", async () => {
    mockCreateOrgInvitation.mockRejectedValueOnce(new Error("Clerk error"));

    const fd = validFormData();
    fd.set("invites", JSON.stringify([{ email: "fail@example.com", role: "admin" }]));

    const result = await createOrg(fd);
    expect(result).toEqual({ success: true, slug: "waffles" });
  });

  it("handles currentUser with no emailAddresses", async () => {
    mockCurrentUser.mockResolvedValueOnce({
      emailAddresses: [],
      firstName: null,
      lastName: null,
    });

    const result = await createOrg(validFormData());
    expect(result).toEqual({ success: true, slug: "waffles" });
  });

  it("handles currentUser returning null", async () => {
    mockCurrentUser.mockResolvedValueOnce(null);

    const result = await createOrg(validFormData());
    expect(result).toEqual({ success: true, slug: "waffles" });
  });

  it("handles orgCountRow being undefined (fallback to 0)", async () => {
    mockFindFirst.mockResolvedValueOnce(null);
    mockCountWhere.mockResolvedValueOnce([undefined]);

    const result = await createOrg(validFormData());
    expect(result).toEqual({ success: true, slug: "waffles" });
  });

  it("succeeds when invitesRaw is empty string", async () => {
    const fd = validFormData();
    fd.set("invites", "");

    const result = await createOrg(fd);
    expect(result).toEqual({ success: true, slug: "waffles" });
    expect(mockCreateOrgInvitation).not.toHaveBeenCalled();
  });

  it("tests all reserved slugs", async () => {
    for (const reserved of ["app", "www", "api", "studio", "status", "docs", "help", "admin"]) {
      const result = await createOrg(validFormData({ slug: reserved }));
      expect(result.success).toBe(false);
    }
  });

  describe("atomic provisioning + rollback", () => {
    it("deletes the Clerk org when the DB insert throws", async () => {
      mockInsertReturning.mockRejectedValueOnce(new Error("DB constraint violation"));

      const result = await createOrg(validFormData());

      expect(result).toEqual({
        success: false,
        error: expect.stringContaining("Failed to provision organization"),
      });
      expect(mockDeleteOrganization).toHaveBeenCalledTimes(1);
      expect(mockDeleteOrganization).toHaveBeenCalledWith("clerk-org-1");
    });

    it("does NOT call deleteOrganization when Clerk createOrganization itself fails", async () => {
      // No Clerk org was created, so there's nothing to roll back.
      mockCreateOrganization.mockRejectedValueOnce(new Error("Clerk API timeout"));

      const result = await createOrg(validFormData());

      expect(result).toEqual({
        success: false,
        error: expect.stringContaining("Failed to provision organization"),
      });
      expect(mockDeleteOrganization).not.toHaveBeenCalled();
    });

    it("does NOT roll back when only an invite fails (best-effort, after success)", async () => {
      // Invites are sent OUTSIDE the rollback try/catch — a failing invite
      // should never delete a successfully-provisioned org.
      mockCreateOrgInvitation.mockRejectedValueOnce(new Error("Clerk invite failed"));

      const fd = validFormData();
      fd.set("invites", JSON.stringify([{ email: "fail@example.com", role: "admin" }]));

      const result = await createOrg(fd);
      expect(result).toEqual({ success: true, slug: "waffles" });
      expect(mockDeleteOrganization).not.toHaveBeenCalled();
    });

    it("still returns the user-facing error when rollback itself fails", async () => {
      // Compensation failing must not mask the original provisioning error.
      mockInsertReturning.mockRejectedValueOnce(new Error("DB down"));
      mockDeleteOrganization.mockRejectedValueOnce(new Error("Clerk down too"));

      const result = await createOrg(validFormData());
      expect(result).toEqual({
        success: false,
        error: expect.stringContaining("Failed to provision organization"),
      });
      expect(mockDeleteOrganization).toHaveBeenCalledTimes(1);
    });

    it("deletes both the DB org row AND the Clerk org when seedOrgAbilities throws", async () => {
      // org insert already committed at this point — without DB rollback the
      // org row would orphan with no Clerk counterpart and no abilities.
      mockSeedOrgAbilities.mockRejectedValueOnce(new Error("abilities seed failed"));

      const result = await createOrg(validFormData());

      expect(result).toEqual({
        success: false,
        error: expect.stringContaining("Failed to provision organization"),
      });
      expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
      expect(mockDeleteOrganization).toHaveBeenCalledWith("clerk-org-1");
    });

    it("deletes both the DB org row AND the Clerk org when profile insert throws", async () => {
      // Profile insert uses onConflictDoNothing — a real DB error (constraint
      // violation, connection blip) still throws and must trigger full rollback.
      mockProfileOnConflict.mockRejectedValueOnce(new Error("profile insert failed"));

      const result = await createOrg(validFormData());

      expect(result).toEqual({
        success: false,
        error: expect.stringContaining("Failed to provision organization"),
      });
      expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
      expect(mockDeleteOrganization).toHaveBeenCalledWith("clerk-org-1");
    });

    it("does NOT call db.delete when only Clerk createOrganization fails (no DB row yet)", async () => {
      mockCreateOrganization.mockRejectedValueOnce(new Error("Clerk down"));

      await createOrg(validFormData());

      expect(mockDeleteWhere).not.toHaveBeenCalled();
      expect(mockDeleteOrganization).not.toHaveBeenCalled();
    });
  });
});
