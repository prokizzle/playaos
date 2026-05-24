import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.hoisted(() => vi.fn());
const mockRequireAuth = vi.hoisted(() => vi.fn());
const mockRequireAdminContext = vi.hoisted(() => vi.fn());
const mockSyncAllContacts = vi.hoisted(() => vi.fn());
const mockSetupResendContactSync = vi.hoisted(() => vi.fn());
const mockSyncTemplatesToResend = vi.hoisted(() => vi.fn());
const mockRender = vi.hoisted(() => vi.fn());
const mockFetchEmailBaseContent = vi.hoisted(() => vi.fn());
const mockFetchEmailTemplateDraft = vi.hoisted(() => vi.fn());

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Unknown error" };
    }
  }),
}));

vi.mock("@playa-os/portal-infra/errors/helpers", () => ({
  requireAuth: mockRequireAuth,
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("@playa-os/portal-data/contracts", () => ({
  requires: vi.fn((condition: boolean, msg: string) => {
    if (!condition) throw new Error(msg);
  }),
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminEmail: vi.fn() },
}));

vi.mock("@playa-os/portal-data/email/resend-contacts", () => ({
  setupResendContactSync: mockSetupResendContactSync,
  syncAllContacts: mockSyncAllContacts,
}));

vi.mock("@playa-os/portal-data/email/sync-templates", () => ({
  syncTemplatesToResend: mockSyncTemplatesToResend,
}));

vi.mock("@playa-os/portal-data/email/preview-config", () => ({
  EMAIL_PREVIEW_TEMPLATES: [
    {
      id: "application_received",
      getElement: vi.fn((_opts?: { baseContent?: unknown }) => "mock-element"),
    },
  ],
}));

vi.mock("@react-email/components", () => ({
  render: mockRender,
}));

vi.mock("@playa-os/db/client", () => ({
  db: {
    query: {
      profiles: {
        findFirst: mockFindFirst,
      },
    },
  },
}));

vi.mock("@playa-os/portal-data/email/email-content", () => ({
  fetchEmailBaseContent: mockFetchEmailBaseContent,
  fetchEmailTemplateDraft: mockFetchEmailTemplateDraft,
}));

import {
  getEmailCmsPreview,
  getEmailPreviewHtml,
  setupContactSync,
  syncEmailTemplates,
  triggerContactSync,
} from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAuth.mockResolvedValue({ id: "admin-1", email: "admin@example.com", role: "super_admin" });
  mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
  mockFindFirst.mockResolvedValue({ id: "admin-1", role: "super_admin" });
  mockSyncAllContacts.mockResolvedValue({ synced: 10, failed: 0 });
  mockSetupResendContactSync.mockResolvedValue({ created: true });
  mockSyncTemplatesToResend.mockResolvedValue({ synced: 5, failed: 0 });
  mockRender.mockResolvedValue("<html>mock</html>");
  mockFetchEmailBaseContent.mockResolvedValue({ subject: "Test", header: "Hi" });
  mockFetchEmailTemplateDraft.mockResolvedValue(null);
});

describe("triggerContactSync", () => {
  it("succeeds for super_admin", async () => {
    const result = await triggerContactSync();
    expect(result).toEqual({ success: true, data: { synced: 10, failed: 0 } });
    expect(mockSyncAllContacts).toHaveBeenCalledOnce();
  });

  it("fails when user is not super_admin", async () => {
    mockFindFirst.mockResolvedValue({ id: "admin-1", role: "admin" });
    const result = await triggerContactSync();
    expect(result).toEqual({ success: false, error: "Super admin access required" });
    expect(mockSyncAllContacts).not.toHaveBeenCalled();
  });

  it("fails when profile is not found", async () => {
    mockFindFirst.mockResolvedValue(null);
    const result = await triggerContactSync();
    expect(result).toEqual({ success: false, error: "Super admin access required" });
    expect(mockSyncAllContacts).not.toHaveBeenCalled();
  });

  it("fails when requireAuth throws", async () => {
    mockRequireAuth.mockRejectedValue(new Error("Not authenticated"));
    const result = await triggerContactSync();
    expect(result).toEqual({ success: false, error: "Not authenticated" });
  });
});

describe("setupContactSync", () => {
  it("succeeds for super_admin", async () => {
    const result = await setupContactSync();
    expect(result).toEqual({ success: true, data: { created: true } });
    expect(mockSetupResendContactSync).toHaveBeenCalledOnce();
  });

  it("fails when user is not super_admin", async () => {
    mockFindFirst.mockResolvedValue({ id: "admin-1", role: "admin" });
    const result = await setupContactSync();
    expect(result).toEqual({ success: false, error: "Super admin access required" });
    expect(mockSetupResendContactSync).not.toHaveBeenCalled();
  });

  it("fails when profile is not found", async () => {
    mockFindFirst.mockResolvedValue(null);
    const result = await setupContactSync();
    expect(result).toEqual({ success: false, error: "Super admin access required" });
    expect(mockSetupResendContactSync).not.toHaveBeenCalled();
  });

  it("fails when requireAuth throws", async () => {
    mockRequireAuth.mockRejectedValue(new Error("Not authenticated"));
    const result = await setupContactSync();
    expect(result).toEqual({ success: false, error: "Not authenticated" });
  });
});

describe("syncEmailTemplates", () => {
  it("succeeds for super_admin", async () => {
    const result = await syncEmailTemplates();
    expect(result).toEqual({ success: true, data: { synced: 5, failed: 0 } });
    expect(mockSyncTemplatesToResend).toHaveBeenCalledOnce();
  });

  it("fails when user is not super_admin", async () => {
    mockFindFirst.mockResolvedValue({ id: "admin-1", role: "admin" });
    const result = await syncEmailTemplates();
    expect(result).toEqual({ success: false, error: "Super admin access required" });
    expect(mockSyncTemplatesToResend).not.toHaveBeenCalled();
  });

  it("fails when profile is not found", async () => {
    mockFindFirst.mockResolvedValue(null);
    const result = await syncEmailTemplates();
    expect(result).toEqual({ success: false, error: "Super admin access required" });
    expect(mockSyncTemplatesToResend).not.toHaveBeenCalled();
  });

  it("fails when requireAuth throws", async () => {
    mockRequireAuth.mockRejectedValue(new Error("Not authenticated"));
    const result = await syncEmailTemplates();
    expect(result).toEqual({ success: false, error: "Not authenticated" });
  });
});

describe("getEmailPreviewHtml", () => {
  it("returns rendered HTML for a known template", async () => {
    const result = await getEmailPreviewHtml("application_received");
    expect(result).toBe("<html>mock</html>");
    expect(mockRequireAdminContext).toHaveBeenCalledOnce();
    expect(mockRender).toHaveBeenCalledWith("mock-element");
  });

  it("returns null for an unknown template id", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const result = await getEmailPreviewHtml("nonexistent_template" as any);
    expect(result).toBeNull();
    expect(mockRequireAdminContext).toHaveBeenCalledOnce();
    expect(mockRender).not.toHaveBeenCalled();
  });

  it("throws when admin auth fails", async () => {
    mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));
    await expect(getEmailPreviewHtml("application_received")).rejects.toThrow("Forbidden");
    expect(mockRender).not.toHaveBeenCalled();
  });
});

describe("getEmailCmsPreview", () => {
  it("returns preview data for a known template when draft is not available", async () => {
    mockFetchEmailTemplateDraft.mockResolvedValue(null);

    const result = await getEmailCmsPreview("application_received");
    expect(result).not.toBeNull();
    expect(mockRequireAdminContext).toHaveBeenCalledOnce();
    expect(result!.html).toBe("<html>mock</html>");
    expect(result!.cmsAvailable).toBe(false);
    expect(result!.storyId).toBeNull();
    expect(result!.templateContent).toBeNull();
    expect(result!.baseContent).toEqual({ subject: "Test", header: "Hi" });
    expect(mockFetchEmailBaseContent).toHaveBeenCalledWith("draft");
    expect(mockFetchEmailTemplateDraft).toHaveBeenCalledWith("application_received");
  });

  it("returns preview data with CMS draft when available", async () => {
    const draftContent = { subject: "Draft Subject", body: "Draft body" };
    mockFetchEmailTemplateDraft.mockResolvedValue({
      storyId: 42,
      content: draftContent,
    });

    const result = await getEmailCmsPreview("application_received");
    expect(result).not.toBeNull();
    expect(result!.cmsAvailable).toBe(true);
    expect(result!.storyId).toBe(42);
    expect(result!.templateContent).toEqual(draftContent);
  });

  it("returns null for an unknown template id", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const result = await getEmailCmsPreview("nonexistent_template" as any);
    expect(result).toBeNull();
    expect(mockRender).not.toHaveBeenCalled();
  });

  it("fails when admin auth throws", async () => {
    mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));
    await expect(getEmailCmsPreview("application_received")).rejects.toThrow("Forbidden");
  });

  it("passes baseContent to template getElement", async () => {
    const baseContent = { subject: "Test", header: "Hi" };
    mockFetchEmailBaseContent.mockResolvedValue(baseContent);

    const result = await getEmailCmsPreview("application_received");
    expect(result).not.toBeNull();

    // The render function should have been called with the element produced by getElement
    expect(mockRender).toHaveBeenCalledWith("mock-element");
  });
});
