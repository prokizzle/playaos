import type { ReactElement, ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockRequireOrgContext, mockGetHistory } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockRequireOrgContext: vi.fn(),
  mockGetHistory: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  requireOrgContext: mockRequireOrgContext,
}));

vi.mock("./actions", () => ({
  getNotificationHistory: mockGetHistory,
  sendPushNotification: vi.fn(),
}));

// Tag mocked components so we can find them in the returned element tree
// without needing a renderer or jsdom.
const COMPOSER_TAG = Symbol("composer");
const CARD_TAG = Symbol("section-card");

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  // Card rendered as a fragment-like passthrough; tag it for traversal.
  Card: Object.assign(({ children }: { children?: ReactNode }) => children ?? null, { __tag: CARD_TAG }),
  PageHeader: () => null,
  StatCard: () => null,
}));

vi.mock("@playa-os/portal-ui/admin/notification-composer", () => ({
  NotificationComposer: Object.assign(() => null, { __tag: COMPOSER_TAG }),
}));

const { default: AdminNotificationsPage } = await import("./page");

/** Walk the JSX tree to find the first element whose `type.__tag` matches. */
function findByTag(node: unknown, tag: symbol): ReactElement | null {
  if (!node || typeof node !== "object") return null;
  const el = node as ReactElement & { type?: { __tag?: symbol } };
  if (el.type && (el.type as { __tag?: symbol }).__tag === tag) return el;
  const children = (el.props as { children?: unknown })?.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      const hit = findByTag(child, tag);
      if (hit) return hit;
    }
  } else if (children) {
    return findByTag(children, tag);
  }
  return null;
}

describe("admin notifications page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockRequireOrgContext.mockResolvedValue({ orgId: "org-1" });
    mockGetHistory.mockResolvedValue({ success: true, data: [] });
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    await AdminNotificationsPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockRequireOrgContext).not.toHaveBeenCalled();
  });

  it("calls getNotificationHistory AFTER admin gate (asserts ordering, not just invocation)", async () => {
    await AdminNotificationsPage();
    expect(mockGetHistory).toHaveBeenCalledTimes(1);
    const gateOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    const historyOrder = mockGetHistory.mock.invocationCallOrder[0];
    expect(gateOrder).toBeLessThan(historyOrder);
  });

  it("forwards the successful history payload to NotificationComposer", async () => {
    const data = [{ id: "n-1", category: "admin_broadcast", title: "T", body: "B" }];
    mockGetHistory.mockResolvedValueOnce({ success: true, data });
    const tree = await AdminNotificationsPage();
    const composer = findByTag(tree, COMPOSER_TAG);
    expect(composer).not.toBeNull();
    expect((composer?.props as { history?: unknown })?.history).toEqual(data);
  });

  it("falls back to empty history when getNotificationHistory returns failure", async () => {
    mockGetHistory.mockResolvedValueOnce({ success: false, error: "boom", code: "UNKNOWN" });
    const tree = await AdminNotificationsPage();
    const composer = findByTag(tree, COMPOSER_TAG);
    expect(composer).not.toBeNull();
    // Critical: failure must produce an empty array, not undefined / Result.
    expect((composer?.props as { history?: unknown })?.history).toEqual([]);
  });
});
