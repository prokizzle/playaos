import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetEmailCmsPreview } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetEmailCmsPreview: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("../../actions", () => ({
  getEmailCmsPreview: mockGetEmailCmsPreview,
}));

vi.mock("@playa-os/portal-data/email/preview-metadata", () => ({
  EMAIL_PREVIEW_METADATA: [
    { id: "application_received", name: "Application Received", description: "Test", category: "Applications" },
  ],
}));

vi.mock("@playa-os/portal-data/email/template-variables", () => ({
  TEMPLATE_VARIABLE_MAP: { application_received: [] },
}));

vi.mock("./preview-client", () => ({
  PreviewClient: () => null,
}));

const { default: EmailPreviewPage } = await import("./page");

describe("admin email preview page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockGetEmailCmsPreview.mockResolvedValue({
      html: "<p>preview</p>",
      cmsAvailable: false,
      storyId: null,
      templateContent: null,
      baseContent: {},
    });
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    await EmailPreviewPage({ params: Promise.resolve({ templateId: "application_received" }) });
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });
});
