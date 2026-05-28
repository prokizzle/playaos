import { beforeEach, describe, expect, it, vi } from "vitest";

const { requirePlatformUser, requireOrgAccess, getOrgSettings, updateOrgSettings, saveSignInOptions } = vi.hoisted(
  () => ({
    requirePlatformUser: vi.fn(),
    requireOrgAccess: vi.fn(),
    getOrgSettings: vi.fn(),
    updateOrgSettings: vi.fn(),
    saveSignInOptions: vi.fn(),
  }),
);

vi.mock("@/lib/platform-auth", () => ({ requirePlatformUser, requireOrgAccess }));
vi.mock("./data", () => ({ getOrgSettings, updateOrgSettings, saveCustomDomain: vi.fn(), saveSignInOptions }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { saveSignInOptions as saveSignInOptionsAction, updateGeneral } from "./actions";

const ORG = "44444444-4444-4444-8444-444444444444";

beforeEach(() => {
  vi.clearAllMocks();
  requirePlatformUser.mockResolvedValue({ id: "caller-supa", email: "sa@test.com", firstName: "S", lastName: "A" });
  requireOrgAccess.mockResolvedValue({ id: ORG, name: "Camp", slug: "camp" });
});

describe("updateGeneral", () => {
  it("returns not_authorized when requireOrgAccess returns null", async () => {
    requireOrgAccess.mockResolvedValue(null);
    const result = await updateGeneral(ORG, { name: "X", description: null, tagline: null });
    expect(result).toEqual({ success: false, error: "You don't have access to this organization." });
    expect(updateOrgSettings).not.toHaveBeenCalled();
  });

  it("merges current branding and persists when authorized", async () => {
    getOrgSettings.mockResolvedValue({ logoUrl: "https://x/l.png", authShowPoweredBy: true });
    const result = await updateGeneral(ORG, { name: "New", description: "d", tagline: "t" });
    expect(updateOrgSettings).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ name: "New", logoUrl: "https://x/l.png" }),
    );
    expect(result).toEqual({ success: true });
  });
});

describe("saveSignInOptions action", () => {
  it("delegates to the data lib when authorized", async () => {
    saveSignInOptions.mockResolvedValue(undefined);
    const result = await saveSignInOptionsAction(ORG, {
      googleEnabled: true,
      appleEnabled: false,
      passkeysEnabled: true,
    });
    expect(saveSignInOptions).toHaveBeenCalledWith(ORG, {
      googleEnabled: true,
      appleEnabled: false,
      passkeysEnabled: true,
    });
    expect(result).toEqual({ success: true });
  });
});
