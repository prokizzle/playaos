import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "user-1",
    userId: "user-1",
    clerkUserId: "clerk-1",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "test@example.com",
  }),
}));

const mockUpdateWhere = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  db: {
    update: () => ({
      set: () => ({
        where: (...args: unknown[]) => mockUpdateWhere(...args),
      }),
    }),
  },
}));

vi.mock("@playa-os/portal-infra/cache/invalidate", () => ({
  invalidate: { settingsBranding: vi.fn() },
}));

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache/invalidate";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { updateBranding } from "./actions";

describe("updateBranding", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("successfully updates branding for admin", async () => {
    const result = await updateBranding({
      logoUrl: "https://example.com/logo.png",
      heroUrl: "https://example.com/hero.png",
      tagline: "Welcome to camp",
      description: "A great camp experience",
    });

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(invalidate.settingsBranding).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("successfully updates branding with null values", async () => {
    const result = await updateBranding({
      logoUrl: null,
      heroUrl: null,
      tagline: null,
      description: null,
    });

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(invalidate.settingsBranding).toHaveBeenCalled();
  });

  it("rejects invalid URL", async () => {
    const result = await updateBranding({
      logoUrl: "not-a-url",
      heroUrl: null,
      tagline: null,
      description: null,
    });

    expect(result.success).toBe(false);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
    expect(invalidate.settingsBranding).not.toHaveBeenCalled();
  });

  it("rejects tagline longer than 120 characters", async () => {
    const result = await updateBranding({
      logoUrl: null,
      heroUrl: null,
      tagline: "a".repeat(121),
      description: null,
    });

    expect(result.success).toBe(false);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
    expect(invalidate.settingsBranding).not.toHaveBeenCalled();
  });

  it("rejects non-admin users", async () => {
    vi.mocked(requireOrgContext).mockResolvedValueOnce({
      orgId: "org-1",
      profileId: "user-1",
      userId: "user-1",
      clerkUserId: "clerk-1",
      clerkOrgId: "clerk-org-1",
      role: "member",
      email: "member@example.com",
    } as ReturnType<typeof requireOrgContext> extends Promise<infer U> ? U : never);

    const result = await updateBranding({
      logoUrl: null,
      heroUrl: null,
      tagline: null,
      description: null,
    });

    expect(result.success).toBe(false);
    expect(result).toHaveProperty("error", "Only admins can update branding");
    expect(mockUpdateWhere).not.toHaveBeenCalled();
    expect(invalidate.settingsBranding).not.toHaveBeenCalled();
  });

  it("handles DB errors gracefully", async () => {
    mockUpdateWhere.mockRejectedValueOnce(new Error("DB error"));

    const result = await updateBranding({
      logoUrl: null,
      heroUrl: null,
      tagline: null,
      description: null,
    });

    expect(result.success).toBe(false);
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "updateBranding" });
    expect(invalidate.settingsBranding).not.toHaveBeenCalled();
  });
});
