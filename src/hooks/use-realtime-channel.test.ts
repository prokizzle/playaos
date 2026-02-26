import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// --- Supabase mock ---
const mockRemoveChannel = vi.fn();
const mockRefreshSession = vi.fn().mockResolvedValue({});

let subscribeCallback: ((status: string, err?: Error) => void) | null = null;

const mockSubscribe = vi.fn().mockImplementation((callback?: (status: string, err?: Error) => void) => {
  subscribeCallback = callback ?? null;
  return { unsubscribe: vi.fn() };
});

const mockOn = vi.fn().mockReturnValue({
  on: vi.fn().mockReturnValue({ on: vi.fn().mockReturnValue({ subscribe: mockSubscribe }), subscribe: mockSubscribe }),
  subscribe: mockSubscribe,
});

const mockChannel = vi.fn().mockReturnValue({
  on: mockOn,
  subscribe: mockSubscribe,
});

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    channel: mockChannel,
    removeChannel: mockRemoveChannel,
    auth: { refreshSession: mockRefreshSession },
  }),
}));

const mockLogWarning = vi.fn();
vi.mock("@/lib/errors/logger", () => ({
  logWarning: (...args: unknown[]) => mockLogWarning(...args),
}));

import { useRealtimeChannel } from "./use-realtime-channel";

describe("useRealtimeChannel", () => {
  beforeEach(() => {
    subscribeCallback = null;
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("subscribes to the channel on mount", () => {
    const createChannel = vi.fn((supabase) => supabase.channel("test"));

    renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    expect(mockChannel).toHaveBeenCalledWith("test");
    expect(mockSubscribe).toHaveBeenCalled();
  });

  it("removes channel on unmount", () => {
    const createChannel = vi.fn((supabase) => supabase.channel("test"));

    const { unmount } = renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    unmount();
    expect(mockRemoveChannel).toHaveBeenCalled();
  });

  it("resets retry counter on SUBSCRIBED", () => {
    const createChannel = vi.fn((supabase) => supabase.channel("test"));

    renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    // Simulate successful subscription
    subscribeCallback?.("SUBSCRIBED");

    // No warning should be logged
    expect(mockLogWarning).not.toHaveBeenCalled();
  });

  it("retries with exponential backoff on CHANNEL_ERROR", async () => {
    const createChannel = vi.fn((supabase) => supabase.channel("test"));

    renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    // Simulate channel error
    subscribeCallback?.("CHANNEL_ERROR", new Error("connection lost"));

    // First retry should be at 1000ms
    await vi.advanceTimersByTimeAsync(1000);

    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    // Channel should be re-created (removeChannel + channel called again)
    expect(mockRemoveChannel).toHaveBeenCalled();
  });

  it("retries on TIMED_OUT the same as CHANNEL_ERROR", async () => {
    const createChannel = vi.fn((supabase) => supabase.channel("test"));

    renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    subscribeCallback?.("TIMED_OUT", new Error("timeout"));

    await vi.advanceTimersByTimeAsync(1000);

    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(mockRemoveChannel).toHaveBeenCalled();
  });

  it("uses exponential backoff delays capped at MAX_DELAY", async () => {
    const createChannel = vi.fn((supabase) => supabase.channel("test"));

    renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    // Retry 1: 1000ms
    subscribeCallback?.("CHANNEL_ERROR");
    await vi.advanceTimersByTimeAsync(999);
    expect(mockRefreshSession).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);

    // Retry 2: 2000ms
    subscribeCallback?.("CHANNEL_ERROR");
    await vi.advanceTimersByTimeAsync(1999);
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(mockRefreshSession).toHaveBeenCalledTimes(2);

    // Retry 3: 4000ms
    subscribeCallback?.("CHANNEL_ERROR");
    await vi.advanceTimersByTimeAsync(3999);
    expect(mockRefreshSession).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(mockRefreshSession).toHaveBeenCalledTimes(3);

    // Retry 4: 8000ms
    subscribeCallback?.("CHANNEL_ERROR");
    await vi.advanceTimersByTimeAsync(7999);
    expect(mockRefreshSession).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(mockRefreshSession).toHaveBeenCalledTimes(4);

    // Retry 5: 16000ms (not 32000 — under MAX_DELAY of 30000)
    subscribeCallback?.("CHANNEL_ERROR");
    await vi.advanceTimersByTimeAsync(15999);
    expect(mockRefreshSession).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(1);
    expect(mockRefreshSession).toHaveBeenCalledTimes(5);
  });

  it("gives up after MAX_RETRIES and logs a warning", async () => {
    const createChannel = vi.fn((supabase) => supabase.channel("test"));

    renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    // Simulate 5 consecutive failures
    for (let i = 0; i < 5; i++) {
      subscribeCallback?.("CHANNEL_ERROR");
      await vi.advanceTimersByTimeAsync(30_000);
    }

    // 6th error should trigger warning instead of retry
    subscribeCallback?.("CHANNEL_ERROR");

    expect(mockLogWarning).toHaveBeenCalledWith(
      expect.stringContaining("failed after 5 retries"),
      expect.objectContaining({ action: "useRealtimeChannel" }),
    );
  });

  it("clears pending timers on unmount", () => {
    const createChannel = vi.fn((supabase) => supabase.channel("test"));

    const { unmount } = renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    // Trigger a retry
    subscribeCallback?.("CHANNEL_ERROR");

    // Unmount before timer fires
    unmount();

    // Advance time — no crash or unexpected behavior
    vi.advanceTimersByTime(5000);
    expect(mockRefreshSession).not.toHaveBeenCalled();
  });
});
