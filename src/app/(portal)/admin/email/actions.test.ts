import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Unknown error" };
    }
  }),
}));

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn(() => Promise.resolve({ id: "admin-1" })),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("@/lib/contracts", () => ({
  requires: vi.fn((condition: boolean, msg: string) => {
    if (!condition) throw new Error(msg);
  }),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { adminEmail: vi.fn() },
}));

vi.mock("@/lib/email/resend-contacts", () => ({
  setupResendContactSync: vi.fn(() => Promise.resolve({})),
  syncAllContacts: vi.fn(() => Promise.resolve({ synced: 10, failed: 0 })),
}));

vi.mock("@/lib/email/sync-templates", () => ({
  syncTemplatesToResend: vi.fn(() => Promise.resolve({ synced: 5, failed: 0 })),
}));

vi.mock("@/lib/email/preview-config", () => ({
  EMAIL_PREVIEW_TEMPLATES: [],
}));

vi.mock("@react-email/components", () => ({
  render: vi.fn(() => Promise.resolve("<html>mock</html>")),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      profiles: {
        findFirst: vi.fn(() => Promise.resolve({ id: "admin-1", role: "super_admin" })),
      },
    },
  },
}));

import { getEmailPreviewHtml } from "./actions";

describe("email actions", () => {
  it("getEmailPreviewHtml returns null when template not in preview list", async () => {
    const result = await getEmailPreviewHtml("application_received");
    expect(result).toBeNull();
  });
});
