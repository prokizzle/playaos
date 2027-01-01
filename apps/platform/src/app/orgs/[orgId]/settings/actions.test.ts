import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  requirePlatformUser,
  requireOrgAccess,
  getOrgSettings,
  updateOrgSettings,
  saveCustomDomain,
  saveSignInOptions,
  refreshCustomDomainVerification,
  getCustomDomainState,
} = vi.hoisted(() => ({
  requirePlatformUser: vi.fn(),
  requireOrgAccess: vi.fn(),
  getOrgSettings: vi.fn(),
  updateOrgSettings: vi.fn(),
  saveCustomDomain: vi.fn(),
  saveSignInOptions: vi.fn(),
  refreshCustomDomainVerification: vi.fn(),
  getCustomDomainState: vi.fn(),
}));

const { uploadFile, getPublicUrl, deleteFile, extractStorageKey } = vi.hoisted(() => ({
  uploadFile: vi.fn(),
  getPublicUrl: vi.fn(),
  deleteFile: vi.fn(),
  extractStorageKey: vi.fn(),
}));

vi.mock("@/lib/platform-auth", () => ({ requirePlatformUser, requireOrgAccess }));
vi.mock("./data", () => ({
  getOrgSettings,
  updateOrgSettings,
  saveCustomDomain,
  saveSignInOptions,
  refreshCustomDomainVerification,
  getCustomDomainState,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/cache/invalidate", () => ({
  invalidate: {
    orgSettings: vi.fn(),
    platformSession: vi.fn(),
    moderationQueue: vi.fn(),
    givebutterIntegrations: vi.fn(),
  },
}));
vi.mock("@playa-os/portal-infra/storage", () => ({ uploadFile, getPublicUrl, deleteFile, extractStorageKey }));

import {
  refreshCustomDomain as refreshCustomDomainAction,
  removeBrandingImage,
  saveCustomDomain as saveCustomDomainAction,
  saveSignInOptions as saveSignInOptionsAction,
  updateBranding,
  updateGeneral,
  uploadBrandingImage,
} from "./actions";

const ORG = "44444444-4444-4444-8444-444444444444";

beforeEach(() => {
  vi.clearAllMocks();
  requirePlatformUser.mockResolvedValue({ id: "caller-supa", email: "sa@test.com", firstName: "S", lastName: "A" });
  requireOrgAccess.mockResolvedValue({ id: ORG, name: "Camp", slug: "camp" });
  uploadFile.mockResolvedValue({ path: `${ORG}/logo-123.png` });
  getPublicUrl.mockReturnValue(`https://cdn.example/branding/${ORG}/logo-123.png`);
  getOrgSettings.mockResolvedValue(null);
  extractStorageKey.mockReturnValue(`${ORG}/old-object.png`);
  deleteFile.mockResolvedValue(undefined);
  updateOrgSettings.mockResolvedValue(undefined);
  saveCustomDomain.mockResolvedValue(undefined);
});

describe("updateGeneral", () => {
  it("returns not_authorized when requireOrgAccess returns null", async () => {
    requireOrgAccess.mockResolvedValue(null);
    const result = await updateGeneral(ORG, { name: "X", description: null, tagline: null, contactEmail: null });
    expect(result).toEqual({ success: false, error: "You don't have access to this organization." });
    expect(updateOrgSettings).not.toHaveBeenCalled();
  });

  it("persists only the identity fields it owns when authorized", async () => {
    const result = await updateGeneral(ORG, { name: "New", description: "d", tagline: "t", contactEmail: null });
    expect(updateOrgSettings).toHaveBeenCalledWith(ORG, {
      name: "New",
      description: "d",
      tagline: "t",
      contactEmail: null,
      emailFromName: "PlayaOS",
    });
    expect(result).toEqual({ success: true });
  });

  it("rejects a name that reads as PlayaOS and writes nothing", async () => {
    const result = await updateGeneral(ORG, { name: "PlayaOS", description: null, tagline: null, contactEmail: null });
    expect(result).toEqual({ success: false, error: expect.stringContaining("PlayaOS") });
    expect(updateOrgSettings).not.toHaveBeenCalled();
  });

  it("does not write image or color columns (no clobber of concurrent uploads)", async () => {
    await updateGeneral(ORG, { name: "New", description: "d", tagline: "t", contactEmail: null });
    const written = updateOrgSettings.mock.calls[0][1];
    for (const key of ["logoUrl", "heroUrl", "authLogoUrl", "authPrimaryColor"]) {
      expect(written).not.toHaveProperty(key);
    }
  });

  it("saves a valid contactEmail", async () => {
    const result = await updateGeneral(ORG, {
      name: "Camp X",
      description: null,
      tagline: null,
      contactEmail: "help@camp.org",
    });
    expect(result).toEqual({ success: true });
    expect(updateOrgSettings).toHaveBeenCalledWith(ORG, expect.objectContaining({ contactEmail: "help@camp.org" }));
  });

  it("clears contactEmail when empty", async () => {
    const result = await updateGeneral(ORG, { name: "Camp X", description: null, tagline: null, contactEmail: "" });
    expect(result).toEqual({ success: true });
    expect(updateOrgSettings).toHaveBeenCalledWith(ORG, expect.objectContaining({ contactEmail: null }));
  });

  it("rejects an invalid contactEmail", async () => {
    const result = await updateGeneral(ORG, {
      name: "Camp X",
      description: null,
      tagline: null,
      contactEmail: "not-an-email",
    });
    expect(result.success).toBe(false);
  });
});

describe("uploadBrandingImage", () => {
  function imageForm(file: File): FormData {
    const fd = new FormData();
    fd.append("file", file);
    return fd;
  }

  it("uploads to the branding bucket and persists the public URL", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "logo.png", { type: "image/png" });
    const result = await uploadBrandingImage(ORG, "logo", imageForm(file));

    expect(uploadFile).toHaveBeenCalledWith(
      "branding",
      expect.stringMatching(new RegExp(`^${ORG}/logo-\\d+-[0-9a-f-]+\\.png$`)),
      file,
      "image/png",
    );
    expect(updateOrgSettings).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ logoUrl: `https://cdn.example/branding/${ORG}/logo-123.png` }),
    );
    expect(result).toEqual({ success: true, data: { url: `https://cdn.example/branding/${ORG}/logo-123.png` } });
  });

  it("produces different paths for two consecutive uploads (concurrent-safe)", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "logo.png", { type: "image/png" });
    await uploadBrandingImage(ORG, "logo", imageForm(file));
    await uploadBrandingImage(ORG, "logo", imageForm(file));

    const firstPath = uploadFile.mock.calls[0][1];
    const secondPath = uploadFile.mock.calls[1][1];
    expect(firstPath).not.toEqual(secondPath);
  });

  it("rejects a non-image file without uploading", async () => {
    const file = new File([new Uint8Array([1])], "doc.pdf", { type: "application/pdf" });
    const result = await uploadBrandingImage(ORG, "logo", imageForm(file));

    expect(result.success).toBe(false);
    expect(uploadFile).not.toHaveBeenCalled();
    expect(updateOrgSettings).not.toHaveBeenCalled();
  });

  it("rejects an unsupported image MIME without uploading", async () => {
    const file = new File([new Uint8Array([1])], "photo.heic", { type: "image/heic" });
    const result = await uploadBrandingImage(ORG, "logo", imageForm(file));

    expect(result).toEqual({
      success: false,
      error: "Unsupported image type. Use PNG, JPEG, WEBP, or GIF.",
    });
    expect(uploadFile).not.toHaveBeenCalled();
    expect(updateOrgSettings).not.toHaveBeenCalled();
  });

  it("rejects an SVG upload (stored-XSS vector) without uploading", async () => {
    const file = new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" });
    const result = await uploadBrandingImage(ORG, "logo", imageForm(file));

    expect(result).toEqual({
      success: false,
      error: "Unsupported image type. Use PNG, JPEG, WEBP, or GIF.",
    });
    expect(uploadFile).not.toHaveBeenCalled();
    expect(updateOrgSettings).not.toHaveBeenCalled();
  });

  it("refuses to delete a prior object outside the caller org's namespace (cross-tenant guard)", async () => {
    // A crafted/legacy URL points at another org's stored object.
    getOrgSettings.mockResolvedValue({ logoUrl: "https://cdn.example/branding/other-org/logo.png" });
    extractStorageKey.mockReturnValue("other-org/logo.png");
    const file = new File([new Uint8Array([1, 2, 3])], "logo.png", { type: "image/png" });

    const result = await uploadBrandingImage(ORG, "logo", imageForm(file));

    expect(result.success).toBe(true);
    // The cross-tenant key must NOT be deleted via the service-role client.
    expect(deleteFile).not.toHaveBeenCalledWith("branding", "other-org/logo.png");
  });

  it("best-effort deletes the prior object after a successful replace", async () => {
    getOrgSettings.mockResolvedValue({ logoUrl: "https://cdn.example/branding/old.png" });
    extractStorageKey.mockReturnValue(`${ORG}/old.png`);
    const file = new File([new Uint8Array([1, 2, 3])], "logo.png", { type: "image/png" });

    const result = await uploadBrandingImage(ORG, "logo", imageForm(file));

    expect(result.success).toBe(true);
    expect(deleteFile).toHaveBeenCalledWith("branding", `${ORG}/old.png`);
  });

  it("succeeds even when deleting the prior object throws", async () => {
    getOrgSettings.mockResolvedValue({ logoUrl: "https://cdn.example/branding/old.png" });
    extractStorageKey.mockReturnValue(`${ORG}/old.png`);
    deleteFile.mockRejectedValue(new Error("storage miss"));
    const file = new File([new Uint8Array([1, 2, 3])], "logo.png", { type: "image/png" });

    const result = await uploadBrandingImage(ORG, "logo", imageForm(file));

    expect(result.success).toBe(true);
  });

  it("deletes the newly uploaded object when a post-upload step fails", async () => {
    getOrgSettings.mockResolvedValue({ logoUrl: null });
    getPublicUrl.mockImplementation(() => {
      throw new Error("boom");
    });
    const file = new File([new Uint8Array([1, 2, 3])], "logo.png", { type: "image/png" });

    const result = await uploadBrandingImage(ORG, "logo", imageForm(file));

    expect(result.success).toBe(false);
    expect(uploadFile).toHaveBeenCalled();
    expect(deleteFile).toHaveBeenCalledWith(
      "branding",
      expect.stringMatching(new RegExp(`^${ORG}/logo-\\d+-[0-9a-f-]+\\.png$`)),
    );
  });

  it("rejects an oversize file without uploading", async () => {
    const big = new File(["x"], "big.png", { type: "image/png" });
    Object.defineProperty(big, "size", { value: 6 * 1024 * 1024 });
    const result = await uploadBrandingImage(ORG, "logo", imageForm(big));

    expect(result.success).toBe(false);
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it("returns an error when no file is provided", async () => {
    const result = await uploadBrandingImage(ORG, "logo", new FormData());
    expect(result.success).toBe(false);
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it("is not authorized when requireOrgAccess returns null", async () => {
    requireOrgAccess.mockResolvedValue(null);
    const file = new File([new Uint8Array([1])], "logo.png", { type: "image/png" });
    const result = await uploadBrandingImage(ORG, "logo", imageForm(file));
    expect(result).toEqual({ success: false, error: "You don't have access to this organization." });
    expect(uploadFile).not.toHaveBeenCalled();
  });
});

describe("branding kind validation (PLAT-04)", () => {
  const hostile = ["../victim/logo.png#", "../../other-bucket/x#", "toString", "__proto__", "unknown"];

  it.each(hostile)("uploadBrandingImage rejects kind %s without touching storage", async (kind) => {
    const fd = new FormData();
    fd.append("file", new File([new Uint8Array([1])], "a.png", { type: "image/png" }));
    const result = await uploadBrandingImage(ORG, kind as never, fd);
    expect(result.success).toBe(false);
    expect(uploadFile).not.toHaveBeenCalled();
    expect(updateOrgSettings).not.toHaveBeenCalled();
  });

  it.each(hostile)("removeBrandingImage rejects kind %s without touching settings", async (kind) => {
    const result = await removeBrandingImage(ORG, kind as never);
    expect(result.success).toBe(false);
    expect(updateOrgSettings).not.toHaveBeenCalled();
    expect(deleteFile).not.toHaveBeenCalled();
  });
});

describe("removeBrandingImage", () => {
  it("nulls the column for the kind", async () => {
    const result = await removeBrandingImage(ORG, "hero");
    expect(updateOrgSettings).toHaveBeenCalledWith(ORG, { heroUrl: null });
    expect(result).toEqual({ success: true });
  });

  it("best-effort deletes the stored object when one exists", async () => {
    getOrgSettings.mockResolvedValue({ heroUrl: "https://cdn.example/branding/hero.png" });
    extractStorageKey.mockReturnValue(`${ORG}/hero.png`);
    const result = await removeBrandingImage(ORG, "hero");
    expect(deleteFile).toHaveBeenCalledWith("branding", `${ORG}/hero.png`);
    expect(result).toEqual({ success: true });
  });

  it("succeeds even when deleting the stored object throws", async () => {
    getOrgSettings.mockResolvedValue({ heroUrl: "https://cdn.example/branding/hero.png" });
    extractStorageKey.mockReturnValue(`${ORG}/hero.png`);
    deleteFile.mockRejectedValue(new Error("storage miss"));
    const result = await removeBrandingImage(ORG, "hero");
    expect(result).toEqual({ success: true });
  });

  it("is not authorized when requireOrgAccess returns null", async () => {
    requireOrgAccess.mockResolvedValue(null);
    const result = await removeBrandingImage(ORG, "hero");
    expect(result).toEqual({ success: false, error: "You don't have access to this organization." });
    expect(updateOrgSettings).not.toHaveBeenCalled();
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

describe("updateBranding", () => {
  it("rejects an invalid hex color without writing", async () => {
    const result = await updateBranding(ORG, {
      authPrimaryColor: "red",
      authLegalCopy: null,
      authShowPoweredBy: true,
    });
    expect(result.success).toBe(false);
    expect(updateOrgSettings).not.toHaveBeenCalled();
  });

  it("persists a valid hex color and does not write image columns", async () => {
    const result = await updateBranding(ORG, {
      authPrimaryColor: "#ffffff",
      authLegalCopy: "Legal",
      authShowPoweredBy: false,
    });
    expect(result).toEqual({ success: true });
    expect(updateOrgSettings).toHaveBeenCalledWith(ORG, {
      authPrimaryColor: "#ffffff",
      authLegalCopy: "Legal",
      authShowPoweredBy: false,
    });
    const written = updateOrgSettings.mock.calls[0][1];
    for (const key of ["logoUrl", "heroUrl", "authLogoUrl"]) {
      expect(written).not.toHaveProperty(key);
    }
  });
});

describe("saveCustomDomain action", () => {
  const emptyState = {
    customDomain: null,
    authCustomDomain: null,
    customDomainVerifiedAt: null,
    authCustomDomainVerifiedAt: null,
    dns: null,
    authDns: null,
    vercelConfigured: false,
  };

  beforeEach(() => {
    saveCustomDomain.mockResolvedValue({ state: emptyState });
  });

  it("clears the domain to null for an empty string", async () => {
    const result = await saveCustomDomainAction(ORG, { customDomain: "", authCustomDomain: null });
    expect(result.success).toBe(true);
    expect(saveCustomDomain).toHaveBeenCalledWith(ORG, null, null);
  });

  it("persists a valid host", async () => {
    saveCustomDomain.mockResolvedValue({
      state: { ...emptyState, customDomain: "camp.example.com", vercelConfigured: true },
    });
    const result = await saveCustomDomainAction(ORG, { customDomain: "camp.example.com", authCustomDomain: null });
    expect(result.success).toBe(true);
    expect(saveCustomDomain).toHaveBeenCalledWith(ORG, "camp.example.com", null);
  });

  it("rejects an invalid host without writing", async () => {
    const result = await saveCustomDomainAction(ORG, { customDomain: "not a host", authCustomDomain: null });
    expect(result.success).toBe(false);
    expect(saveCustomDomain).not.toHaveBeenCalled();
  });
});

describe("refreshCustomDomain action", () => {
  it("returns refreshed state", async () => {
    refreshCustomDomainVerification.mockResolvedValue({
      customDomain: "camp.example.com",
      authCustomDomain: null,
      customDomainVerifiedAt: "2026-09-14T00:00:00.000Z",
      authCustomDomainVerifiedAt: null,
      dns: {
        cname: { type: "CNAME", name: "camp", value: "cname.vercel-dns.com" },
        apexHint: null,
        vercelRecords: null,
      },
      authDns: null,
      vercelConfigured: true,
    });
    const result = await refreshCustomDomainAction(ORG);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data?.customDomainVerifiedAt).toBe("2026-09-14T00:00:00.000Z");
    }
  });
});
