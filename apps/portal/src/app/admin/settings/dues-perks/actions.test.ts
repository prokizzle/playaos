import { beforeEach, describe, expect, it, vi } from "vitest";

const saveOrgContent = vi.fn();
vi.mock("@/lib/content/save-org-content", () => ({ saveOrgContent: (...a: unknown[]) => saveOrgContent(...a) }));

const requireAdminContext = vi.fn();
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: (...a: unknown[]) => requireAdminContext(...a),
}));

import { saveDuesPerks, saveDuesSections } from "./actions";

describe("saveDuesPerks", () => {
  beforeEach(() => {
    saveOrgContent.mockReset();
    requireAdminContext.mockReset();
    requireAdminContext.mockResolvedValue(undefined);
  });

  it("persists a valid perks list", async () => {
    const res = await saveDuesPerks([{ label: "Heated Showers", icon: "ShowerHead" }]);
    expect(res).toEqual({ success: true });
    expect(saveOrgContent).toHaveBeenCalledWith("dues_perks", {
      valueRich: [{ label: "Heated Showers", icon: "ShowerHead" }],
    });
  });

  it("rejects an empty label", async () => {
    const res = await saveDuesPerks([{ label: "  ", icon: "ShowerHead" }]);
    expect(res.success).toBe(false);
    expect(saveOrgContent).not.toHaveBeenCalled();
  });

  it("rejects an unknown icon", async () => {
    const res = await saveDuesPerks([{ label: "X", icon: "NotReal" }]);
    expect(res.success).toBe(false);
    expect(saveOrgContent).not.toHaveBeenCalled();
  });

  it("rejects more than 20 perks", async () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ label: `P${i}`, icon: "CircleCheck" }));
    const res = await saveDuesPerks(many);
    expect(res.success).toBe(false);
    expect(saveOrgContent).not.toHaveBeenCalled();
  });

  it("rejects when the caller is not an admin", async () => {
    requireAdminContext.mockRejectedValueOnce(new Error("Forbidden"));
    await expect(saveDuesPerks([{ label: "X", icon: "ShowerHead" }])).rejects.toThrow();
    expect(saveOrgContent).not.toHaveBeenCalled();
  });
});

describe("saveDuesSections", () => {
  beforeEach(() => {
    saveOrgContent.mockReset();
    requireAdminContext.mockReset();
    requireAdminContext.mockResolvedValue(undefined);
  });

  it("persists a valid section-flags object", async () => {
    const flags = { rvNote: true, partnerNote: false, checkoutHelp: true, financialAssistance: false };
    const res = await saveDuesSections(flags);
    expect(res).toEqual({ success: true });
    expect(saveOrgContent).toHaveBeenCalledWith("dues_page_sections", { valueRich: flags });
  });

  it("rejects a missing/invalid boolean", async () => {
    const res = await saveDuesSections({
      rvNote: true,
      partnerNote: true,
      checkoutHelp: "yes",
    } as never);
    expect(res.success).toBe(false);
    expect(saveOrgContent).not.toHaveBeenCalled();
  });

  it("rejects when the caller is not an admin", async () => {
    requireAdminContext.mockRejectedValueOnce(new Error("Forbidden"));
    await expect(
      saveDuesSections({ rvNote: true, partnerNote: true, checkoutHelp: true, financialAssistance: true }),
    ).rejects.toThrow();
    expect(saveOrgContent).not.toHaveBeenCalled();
  });
});
