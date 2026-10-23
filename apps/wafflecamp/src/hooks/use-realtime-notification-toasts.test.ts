vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mock Supabase client
const mockSubscribe = vi.fn().mockImplementation((callback?: (status: string) => void) => {
  callback?.("SUBSCRIBED");
  return { unsubscribe: vi.fn() };
});
const mockRemoveChannel = vi.fn();

let broadcastHandler: ((event: { payload: unknown }) => void) | null = null;

const mockOn = vi.fn().mockImplementation((_type: string, _filter: unknown, handler: unknown) => {
  broadcastHandler = handler as (event: { payload: unknown }) => void;
  return { on: mockOn, subscribe: mockSubscribe };
});

const mockChannel = vi.fn().mockReturnValue({
  on: mockOn,
  subscribe: mockSubscribe,
});

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    channel: mockChannel,
    removeChannel: mockRemoveChannel,
    auth: { refreshSession: vi.fn().mockResolvedValue({}) },
  }),
}));

import { useRealtimeNotificationToasts } from "./use-realtime-notification-toasts";

describe("useRealtimeNotificationToasts", () => {
  beforeEach(() => {
    broadcastHandler = null;
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("subscribes to broadcast channel scoped by role", () => {
    const onNotification = vi.fn();
    renderHook(() => useRealtimeNotificationToasts({ role: "admin", onNotification }));

    expect(mockChannel).toHaveBeenCalledWith("notifications:admin");
    expect(mockOn).toHaveBeenCalledWith("broadcast", { event: "notify" }, expect.any(Function));
    expect(mockSubscribe).toHaveBeenCalled();
  });

  it("subscribes to member channel when role is member", () => {
    const onNotification = vi.fn();
    renderHook(() => useRealtimeNotificationToasts({ role: "member", onNotification }));

    expect(mockChannel).toHaveBeenCalledWith("notifications:member");
  });

  it("removes channel on unmount", () => {
    const onNotification = vi.fn();
    const { unmount } = renderHook(() => useRealtimeNotificationToasts({ role: "admin", onNotification }));

    unmount();
    expect(mockRemoveChannel).toHaveBeenCalled();
  });

  it("calls onNotification when a broadcast is received", () => {
    const onNotification = vi.fn();
    renderHook(() => useRealtimeNotificationToasts({ role: "admin", onNotification }));

    expect(broadcastHandler).toBeDefined();

    broadcastHandler?.({
      payload: {
        title: "New Application",
        body: "Jane Doe submitted an application",
        category: "application_received",
        link: "/admin/applications",
      },
    });

    expect(onNotification).toHaveBeenCalledWith({
      title: "New Application",
      body: "Jane Doe submitted an application",
      category: "application_received",
      link: "/admin/applications",
    });
  });

  it("ignores broadcast with missing title or body", () => {
    const onNotification = vi.fn();
    renderHook(() => useRealtimeNotificationToasts({ role: "admin", onNotification }));

    broadcastHandler?.({ payload: { title: "", body: "test", category: "admin_broadcast" } });
    expect(onNotification).not.toHaveBeenCalled();

    broadcastHandler?.({ payload: { title: "test", body: "", category: "admin_broadcast" } });
    expect(onNotification).not.toHaveBeenCalled();

    broadcastHandler?.({ payload: {} });
    expect(onNotification).not.toHaveBeenCalled();
  });

  it("handles null payload gracefully", () => {
    const onNotification = vi.fn();
    renderHook(() => useRealtimeNotificationToasts({ role: "admin", onNotification }));

    broadcastHandler?.({ payload: null });
    expect(onNotification).not.toHaveBeenCalled();
  });
});
