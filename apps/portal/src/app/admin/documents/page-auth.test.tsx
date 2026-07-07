import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireOrgContext, mockSelectCall } = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockSelectCall: { value: 0 },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mockRequireOrgContext,
}));

vi.mock("./actions", () => ({
  createDocument: vi.fn(),
  deleteDocument: vi.fn(),
  getDocumentDownloadUrl: vi.fn(),
  toggleDocumentActive: vi.fn(),
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));

vi.mock("./documents-table", () => ({ DocumentsTable: () => null }));
vi.mock("./upload-document-dialog", () => ({ UploadDocumentDialog: () => null }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: vi.fn(() => {
      mockSelectCall.value += 1;
      if (mockSelectCall.value === 1) {
        return {
          from: vi.fn(() => ({
            where: vi.fn(() => ({
              orderBy: vi.fn().mockResolvedValue([]),
            })),
          })),
        };
      }
      return {
        from: vi.fn(() => ({
          where: vi.fn().mockResolvedValue([{ count: 0 }]),
        })),
      };
    }),
  },
}));

const { default: AdminDocumentsPage } = await import("./page");

describe("admin documents page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectCall.value = 0;
    mockRequireOrgContext.mockResolvedValue({ orgId: "org-1", userId: "user-1" });
  });

  it("gates entry with requireOrgContext", async () => {
    await AdminDocumentsPage();
    expect(mockRequireOrgContext).toHaveBeenCalledTimes(1);
  });
});
