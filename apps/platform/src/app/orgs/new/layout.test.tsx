import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequirePlatformStaff = vi.hoisted(() => vi.fn());

vi.mock("@/lib/platform-auth", () => ({ requirePlatformStaff: mockRequirePlatformStaff }));

const { default: NewOrgLayout } = await import("./layout");

describe("NewOrgLayout", () => {
  beforeEach(() => {
    mockRequirePlatformStaff.mockReset();
  });

  it("renders children for platform staff", async () => {
    mockRequirePlatformStaff.mockResolvedValue({ id: "staff-1" });
    const child = "child";
    await expect(NewOrgLayout({ children: child })).resolves.toBe(child);
  });

  it("propagates the 404 for non-staff so the wizard never renders", async () => {
    mockRequirePlatformStaff.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(NewOrgLayout({ children: "child" })).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
