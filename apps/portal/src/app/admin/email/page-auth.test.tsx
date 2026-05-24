import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("@playa-os/portal-ui/ui/section-card", () => ({
  SectionCard: ({ children }: { children: React.ReactNode }) => children,
}));

const { default: AdminEmailPage } = await import("./page");

describe("admin email index page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    await AdminEmailPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });
});
