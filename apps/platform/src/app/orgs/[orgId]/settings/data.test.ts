import { beforeEach, describe, expect, it, vi } from "vitest";

const orgRow = vi.fn();
const updateSet = vi.fn();

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({ where: vi.fn(() => ({ limit: vi.fn(() => orgRow()) })) })),
    })),
    update: vi.fn(() => ({
      set: vi.fn((values: Record<string, unknown>) => {
        updateSet(values);
        return { where: vi.fn(() => Promise.resolve()) };
      }),
    })),
  },
  organizations: {},
}));

vi.mock("drizzle-orm", () => ({ eq: vi.fn() }));

vi.mock("@playa-os/portal-data/settings/auth-sign-in", () => ({
  getAuthSignInSettings: vi.fn(() =>
    Promise.resolve({ googleEnabled: true, appleEnabled: false, passkeysEnabled: false }),
  ),
  setAuthSignInSettings: vi.fn(() => Promise.resolve({})),
}));

import { getOrgSettings, getSignInOptions, updateOrgSettings } from "./data";

const ORG = "44444444-4444-4444-8444-444444444444";

beforeEach(() => {
  orgRow.mockReset();
  updateSet.mockReset();
});

describe("getOrgSettings", () => {
  it("returns identity/branding/plan/domain fields for the org", async () => {
    orgRow.mockResolvedValue([{ name: "Camp Foo", slug: "camp-foo", plan: "free", customDomain: "foo.example" }]);
    await expect(getOrgSettings(ORG)).resolves.toMatchObject({ name: "Camp Foo", plan: "free" });
  });

  it("returns null for an unknown org", async () => {
    orgRow.mockResolvedValue([]);
    await expect(getOrgSettings(ORG)).resolves.toBeNull();
  });
});

describe("updateOrgSettings", () => {
  it("persists identity + branding fields to the org", async () => {
    await updateOrgSettings(ORG, { name: "New Name", authShowPoweredBy: false });
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({ name: "New Name", authShowPoweredBy: false }));
  });

  it("writes only the provided identity field plus updatedAt (no image/color clobber)", async () => {
    await updateOrgSettings(ORG, { name: "X" });
    const payload = updateSet.mock.calls[0][0] as Record<string, unknown>;
    expect(payload).toHaveProperty("name", "X");
    expect(payload).toHaveProperty("updatedAt");
    expect(Object.keys(payload).sort()).toEqual(["name", "updatedAt"]);
    for (const key of ["logoUrl", "heroUrl", "authLogoUrl", "authPrimaryColor"]) {
      expect(payload).not.toHaveProperty(key);
    }
  });

  it("writes a null image column when explicitly cleared, and nothing else", async () => {
    await updateOrgSettings(ORG, { logoUrl: null });
    const payload = updateSet.mock.calls[0][0] as Record<string, unknown>;
    expect(payload).toHaveProperty("logoUrl", null);
    expect(payload).toHaveProperty("updatedAt");
    expect(Object.keys(payload).sort()).toEqual(["logoUrl", "updatedAt"]);
  });
});

describe("getSignInOptions", () => {
  it("delegates to the portal-data helper scoped to the org", async () => {
    const { getAuthSignInSettings } = await import("@playa-os/portal-data/settings/auth-sign-in");
    await getSignInOptions(ORG);
    expect(getAuthSignInSettings).toHaveBeenCalledWith(ORG);
  });
});
