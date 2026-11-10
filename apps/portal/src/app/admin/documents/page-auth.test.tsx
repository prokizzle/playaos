import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockSelectCall } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockSelectCall: { value: 0 },
}));

// The capability guard has its own tests (lib/event-features.test.ts); keep it inert here.
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: vi.fn().mockResolvedValue({ kind: "annual", year: 2030 }),
  eventScopeToken: vi.fn(() => "annual:2030"),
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
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", userId: "user-1" });
  });

  it("gates entry with requireAdminContext", async () => {
    await AdminDocumentsPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });
});
