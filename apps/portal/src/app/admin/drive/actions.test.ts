import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetToken, mockListFiles, mockGetFile, mockGetFilePath } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetToken: vi.fn(),
  mockListFiles: vi.fn(),
  mockGetFile: vi.fn(),
  mockGetFilePath: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  requireOrgContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-data/google/tokens", () => ({
  getValidGoogleAccessToken: mockGetToken,
}));

vi.mock("@playa-os/portal-data/google/drive", () => ({
  listFiles: mockListFiles,
  getFile: mockGetFile,
  getFilePath: mockGetFilePath,
}));

const { listDriveFiles, getDriveFile, getDriveBreadcrumbs } = await import("./actions");

describe("drive actions auth + validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ userId: "user-1", orgId: "org-1" });
    mockGetToken.mockResolvedValue("token-1");
    mockListFiles.mockResolvedValue([]);
    mockGetFile.mockResolvedValue({ id: "f1", name: "f", mimeType: "x", modifiedTime: "", webViewLink: "" });
    mockGetFilePath.mockResolvedValue([]);
  });

  it("listDriveFiles enforces admin context before any Google call", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new Error("forbidden"));
    const result = await listDriveFiles("folder-1");
    expect(result.success).toBe(false);
    expect(mockGetToken).not.toHaveBeenCalled();
    expect(mockListFiles).not.toHaveBeenCalled();
  });

  it("listDriveFiles forwards folderId + search to the Google client", async () => {
    const result = await listDriveFiles("folder-1", "search");
    expect(result.success).toBe(true);
    expect(mockListFiles).toHaveBeenCalledWith("token-1", "folder-1", "search");
  });

  it("getDriveFile rejects empty fileId with VALIDATION before any Google call", async () => {
    const result = await getDriveFile("");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(mockGetFile).not.toHaveBeenCalled();
  });

  it("getDriveFile rejects whitespace-only fileId with VALIDATION", async () => {
    const result = await getDriveFile("   ");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(mockGetFile).not.toHaveBeenCalled();
  });

  it("getDriveFile forwards trimmed id on happy path", async () => {
    const result = await getDriveFile("  f1  ");
    expect(result.success).toBe(true);
    expect(mockGetFile).toHaveBeenCalledWith("token-1", "f1");
  });

  it("getDriveBreadcrumbs rejects empty folderId with VALIDATION", async () => {
    const result = await getDriveBreadcrumbs("");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(mockGetFilePath).not.toHaveBeenCalled();
  });

  it("getDriveBreadcrumbs enforces admin context", async () => {
    mockRequireAdminContext.mockRejectedValueOnce(new Error("forbidden"));
    const result = await getDriveBreadcrumbs("folder-1");
    expect(result.success).toBe(false);
    expect(mockGetFilePath).not.toHaveBeenCalled();
  });
});
