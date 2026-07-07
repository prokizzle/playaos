import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

// Keep the gate test isolated from data + client deps — the default export
// only awaits requireAdminContext + searchParams and returns a <Suspense>
// element; DeliveryContent (and thus the DB) never renders here.
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("../actions", () => ({ retryEmail: vi.fn(), retryAllFailed: vi.fn() }));
vi.mock("./retry-buttons", () => ({ RetryButton: () => null, RetryAllButton: () => null }));
vi.mock("@/components/skeletons", () => ({ PageSkeleton: () => null }));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));

const { default: EmailDeliveryPage } = await import("./page");

describe("admin email delivery page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
  });

  it("gates entry with requireAdminContext", async () => {
    await EmailDeliveryPage({ searchParams: Promise.resolve({}) });
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });
});
