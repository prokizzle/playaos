import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("./email-templates-page", () => ({
  EmailTemplatesPage: () => null,
}));

const { default: AdminEmailTemplatesPage } = await import("./page");

describe("admin email templates page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    await AdminEmailTemplatesPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });
});
