import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockTemplatesList = vi.fn();
const mockTemplatesUpdate = vi.fn();
const mockTemplatesCreate = vi.fn();

vi.mock("./resend-client", () => ({
  getResend: () => ({
    templates: {
      list: mockTemplatesList,
      update: mockTemplatesUpdate,
      create: mockTemplatesCreate,
    },
  }),
  enqueueResend: <T>(fn: () => Promise<T>) => fn(),
}));

const mockLogError = vi.fn();
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
}));

const mockRender = vi.fn().mockResolvedValue("<html>rendered</html>");
vi.mock("react-email", () => ({
  render: (...args: unknown[]) => mockRender(...args),
}));

// Minimal preview templates for testing — two templates with known IDs
vi.mock("./preview-config", () => ({
  EMAIL_PREVIEW_TEMPLATES: [
    { id: "application_received", getElement: () => "el-app-received" },
    { id: "broadcast", getElement: () => "el-broadcast" },
    { id: "orphan_no_metadata", getElement: () => "el-orphan" },
  ],
}));

vi.mock("./preview-metadata", () => ({
  EMAIL_PREVIEW_METADATA: [
    { id: "application_received", name: "Application Received", description: "", category: "Application" },
    { id: "broadcast", name: "Broadcast Message", description: "", category: "Communication" },
    // Note: no entry for "orphan_no_metadata" — tests the `continue` branch
  ],
}));

const mockFetchBaseContent = vi.fn().mockResolvedValue({ footer: "camp" });
vi.mock("./email-content", () => ({
  fetchEmailBaseContent: (...args: unknown[]) => mockFetchBaseContent(...args),
}));

// Import after mocks are registered
const { syncTemplatesToResend } = await import("./sync-templates");

describe("syncTemplatesToResend", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads the camp's base content once for the whole template loop", async () => {
    mockTemplatesList.mockResolvedValue({ data: { data: [] }, error: null });
    mockTemplatesCreate.mockResolvedValue({ data: { id: "new" }, error: null });
    const resend = { templates: { list: mockTemplatesList, update: mockTemplatesUpdate, create: mockTemplatesCreate } };
    await syncTemplatesToResend({ resend: resend as never, prefix: "[Camp]", orgId: "org-1" });
    expect(mockFetchBaseContent).toHaveBeenCalledTimes(1);
    expect(mockFetchBaseContent).toHaveBeenCalledWith("published", "org-1");
    expect(mockRender).toHaveBeenCalledTimes(2);
  });

  it("creates new templates when none exist in Resend", async () => {
    mockTemplatesList.mockResolvedValue({ data: { data: [] }, error: null });
    mockTemplatesCreate
      .mockResolvedValueOnce({ data: { id: "new-1" }, error: null })
      .mockResolvedValueOnce({ data: { id: "new-2" }, error: null });

    const results = await syncTemplatesToResend();

    expect(mockTemplatesList).toHaveBeenCalledWith({ limit: 100 });
    expect(mockTemplatesCreate).toHaveBeenCalledTimes(2);
    expect(mockTemplatesCreate).toHaveBeenCalledWith({
      name: "[PlayaOS] Application Received",
      html: "<html>rendered</html>",
    });
    expect(mockTemplatesCreate).toHaveBeenCalledWith({
      name: "[PlayaOS] Broadcast Message",
      html: "<html>rendered</html>",
    });
    expect(results).toEqual([
      { id: "new-1", name: "[PlayaOS] Application Received", previewId: "application_received", action: "created" },
      { id: "new-2", name: "[PlayaOS] Broadcast Message", previewId: "broadcast", action: "created" },
    ]);
  });

  it("updates existing templates matched by name", async () => {
    mockTemplatesList.mockResolvedValue({
      data: {
        data: [
          { name: "[PlayaOS] Application Received", id: "existing-1" },
          { name: "[PlayaOS] Broadcast Message", id: "existing-2" },
        ],
      },
      error: null,
    });
    mockTemplatesUpdate.mockResolvedValue({ error: null });

    const results = await syncTemplatesToResend();

    expect(mockTemplatesUpdate).toHaveBeenCalledTimes(2);
    expect(mockTemplatesUpdate).toHaveBeenCalledWith("existing-1", {
      html: "<html>rendered</html>",
      name: "[PlayaOS] Application Received",
    });
    expect(mockTemplatesCreate).not.toHaveBeenCalled();
    expect(results).toEqual([
      {
        id: "existing-1",
        name: "[PlayaOS] Application Received",
        previewId: "application_received",
        action: "updated",
      },
      { id: "existing-2", name: "[PlayaOS] Broadcast Message", previewId: "broadcast", action: "updated" },
    ]);
  });

  it("handles mix of new and existing templates", async () => {
    mockTemplatesList.mockResolvedValue({
      data: {
        data: [{ name: "[PlayaOS] Broadcast Message", id: "existing-b" }],
      },
      error: null,
    });
    mockTemplatesUpdate.mockResolvedValue({ error: null });
    mockTemplatesCreate.mockResolvedValue({ data: { id: "new-a" }, error: null });

    const results = await syncTemplatesToResend();

    expect(mockTemplatesCreate).toHaveBeenCalledTimes(1);
    expect(mockTemplatesUpdate).toHaveBeenCalledTimes(1);
    expect(results).toEqual([
      { id: "new-a", name: "[PlayaOS] Application Received", previewId: "application_received", action: "created" },
      { id: "existing-b", name: "[PlayaOS] Broadcast Message", previewId: "broadcast", action: "updated" },
    ]);
  });

  it("throws when templates.list returns an error", async () => {
    mockTemplatesList.mockResolvedValue({
      data: null,
      error: { message: "Unauthorized" },
    });

    await expect(syncTemplatesToResend()).rejects.toThrow("Failed to list Resend templates: Unauthorized");
    expect(mockTemplatesCreate).not.toHaveBeenCalled();
    expect(mockTemplatesUpdate).not.toHaveBeenCalled();
  });

  it("skips templates with no matching metadata (continue branch)", async () => {
    // "orphan_no_metadata" has no entry in EMAIL_PREVIEW_METADATA
    mockTemplatesList.mockResolvedValue({ data: { data: [] }, error: null });
    mockTemplatesCreate.mockResolvedValue({ data: { id: "new-1" }, error: null });

    const results = await syncTemplatesToResend();

    // Only 2 templates should be processed (orphan skipped)
    expect(mockRender).toHaveBeenCalledTimes(2);
    expect(results).toHaveLength(2);
  });

  it("logs error and skips when templates.create returns null data", async () => {
    mockTemplatesList.mockResolvedValue({ data: { data: [] }, error: null });
    mockTemplatesCreate
      .mockResolvedValueOnce({ data: { id: "new-1" }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });

    const results = await syncTemplatesToResend();

    expect(mockTemplatesCreate).toHaveBeenCalledTimes(2);
    expect(results).toEqual([
      { id: "new-1", name: "[PlayaOS] Application Received", previewId: "application_received", action: "created" },
    ]);
    expect(mockLogError).toHaveBeenCalledWith(
      "No template ID returned",
      expect.objectContaining({ action: "syncTemplates.create" }),
    );
  });

  it("logs error and skips when templates.update returns an error", async () => {
    mockTemplatesList.mockResolvedValue({
      data: { data: [{ name: "[PlayaOS] Application Received", id: "existing-1" }] },
      error: null,
    });
    mockTemplatesUpdate.mockResolvedValue({ error: { message: "Rate limited" } });
    mockTemplatesCreate.mockResolvedValue({ data: { id: "new-b" }, error: null });

    const results = await syncTemplatesToResend();

    expect(mockLogError).toHaveBeenCalledWith(
      "Rate limited",
      expect.objectContaining({ action: "syncTemplates.update" }),
    );
    // First template skipped due to update error, second created
    expect(results).toEqual([
      { id: "new-b", name: "[PlayaOS] Broadcast Message", previewId: "broadcast", action: "created" },
    ]);
  });

  it("handles null existing.data gracefully (uses ?? [])", async () => {
    mockTemplatesList.mockResolvedValue({ data: null, error: null });
    mockTemplatesCreate.mockResolvedValue({ data: { id: "new-1" }, error: null });

    const results = await syncTemplatesToResend();

    // Should treat as no existing templates and create all
    expect(mockTemplatesCreate).toHaveBeenCalledTimes(2);
    expect(results).toHaveLength(2);
  });

  it("renders each template element via react-email render()", async () => {
    mockTemplatesList.mockResolvedValue({ data: { data: [] }, error: null });
    mockTemplatesCreate.mockResolvedValue({ data: { id: "x" }, error: null });

    await syncTemplatesToResend();

    expect(mockRender).toHaveBeenCalledWith("el-app-received");
    expect(mockRender).toHaveBeenCalledWith("el-broadcast");
    // orphan element should NOT be rendered (skipped due to missing metadata)
    expect(mockRender).not.toHaveBeenCalledWith("el-orphan");
  });
});
