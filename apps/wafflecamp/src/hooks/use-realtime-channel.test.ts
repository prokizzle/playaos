vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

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

  it("cancels pending retry timer when channel recovers via SUBSCRIBED (lines 55-57)", async () => {
    const createChannel = vi.fn((supabase) => supabase.channel("test"));

    renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    // Trigger a retry which queues a timer
    subscribeCallback?.("CHANNEL_ERROR");

    // Before the timer fires, simulate channel recovering on its own
    subscribeCallback?.("SUBSCRIBED");

    // Advance time — timer should have been cancelled, no refresh attempt
    await vi.advanceTimersByTimeAsync(2000);
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(mockLogWarning).not.toHaveBeenCalled();
  });

  it("logs warning when session refresh returns an error (lines 85-88)", async () => {
    mockRefreshSession.mockResolvedValueOnce({ error: new Error("Token expired") });
    const createChannel = vi.fn((supabase) => supabase.channel("test"));

    renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    subscribeCallback?.("CHANNEL_ERROR");
    await vi.advanceTimersByTimeAsync(1000);

    expect(mockLogWarning).toHaveBeenCalledWith(
      expect.stringContaining("session refresh failed"),
      expect.objectContaining({ action: "useRealtimeChannel" }),
    );
  });

  it("logs warning when session refresh throws (lines 90-98)", async () => {
    mockRefreshSession.mockRejectedValueOnce(new Error("Network error"));
    const createChannel = vi.fn((supabase) => supabase.channel("test"));

    renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    subscribeCallback?.("CHANNEL_ERROR");
    await vi.advanceTimersByTimeAsync(1000);

    expect(mockLogWarning).toHaveBeenCalledWith(
      expect.stringContaining("session refresh threw"),
      expect.objectContaining({ action: "useRealtimeChannel" }),
    );
  });

  it("logs warning when session refresh throws a non-Error value", async () => {
    mockRefreshSession.mockRejectedValueOnce("string error");
    const createChannel = vi.fn((supabase) => supabase.channel("test"));

    renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    subscribeCallback?.("CHANNEL_ERROR");
    await vi.advanceTimersByTimeAsync(1000);

    expect(mockLogWarning).toHaveBeenCalledWith(
      expect.stringContaining("session refresh threw"),
      expect.objectContaining({ extra: expect.objectContaining({ error: "string error" }) }),
    );
  });

  // Branch: line 50 true — subscription callback fires after component unmounts
  it("returns early in subscribe callback when component is already unmounted (line 50 true branch)", () => {
    const createChannel = vi.fn((supabase) => supabase.channel("test"));

    const { unmount } = renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    unmount(); // sets mountedRef.current = false

    // Callback fires after unmount — should return early without logging or retrying
    subscribeCallback?.("CHANNEL_ERROR");

    expect(mockLogWarning).not.toHaveBeenCalled();
    // No retry timer should be set (refresh not called)
    vi.advanceTimersByTime(5000);
    expect(mockRefreshSession).not.toHaveBeenCalled();
  });

  // Branch: line 62 false — unknown status (not SUBSCRIBED, CHANNEL_ERROR, or TIMED_OUT)
  it("ignores unknown subscription statuses (line 62 false branch)", () => {
    const createChannel = vi.fn((supabase) => supabase.channel("test"));

    renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    // Fire with a status that matches neither SUBSCRIBED nor CHANNEL_ERROR/TIMED_OUT
    subscribeCallback?.("CLOSED" as never);

    expect(mockLogWarning).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5000);
    expect(mockRefreshSession).not.toHaveBeenCalled();
  });

  // Branch: line 38 true — subscribe() called recursively after unmount (async race)
  it("returns early in recursive subscribe call after unmount during refresh (line 38 true branch)", async () => {
    // Make refreshSession hang until we manually resolve it
    let resolveRefresh!: (v: object) => void;
    mockRefreshSession.mockImplementation(
      () =>
        new Promise<object>((res) => {
          resolveRefresh = res;
        }),
    );

    const createChannel = vi.fn((supabase) => supabase.channel("test"));
    const { unmount } = renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    // Trigger a retry timer (1000ms)
    subscribeCallback?.("CHANNEL_ERROR");

    // Fire the timer synchronously — async callback starts and suspends at refreshSession
    vi.advanceTimersByTime(1000);

    // Component unmounts while refreshSession is still pending
    unmount();

    // Now resolve the refresh — the suspended async function resumes
    resolveRefresh({});
    // Flush microtasks so the continuation runs
    await Promise.resolve();
    await Promise.resolve();

    // subscribe() was called at line 99, but mountedRef.current === false → line 38 returns early
    // The channel should NOT have been re-created after the unmount
    const channelCallsAfterInitial = mockChannel.mock.calls.length;
    expect(channelCallsAfterInitial).toBe(1); // only the initial mount, no retry channel
  });

  it("cancels existing timer when second CHANNEL_ERROR arrives before first timer fires (B10 arm0 L81: timerRef.current is set)", async () => {
    const createChannel = vi.fn((supabase) => supabase.channel("test"));
    renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    // First error → queues a retry timer; timerRef.current is null before this → arm1 (FALSE) covered
    subscribeCallback?.("CHANNEL_ERROR");

    // Second error before timer fires → timerRef.current is now set → arm0 (TRUE) covered → clearTimeout
    subscribeCallback?.("CHANNEL_ERROR");

    // Verify timer was de-bounced and refreshSession still fires only once
    await vi.advanceTimersByTimeAsync(2000);
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
  });

  it("unmounts cleanly with no pending timer (B14 arm1 L121: timerRef.current is null during cleanup)", () => {
    const createChannel = vi.fn((supabase) => supabase.channel("test"));
    const { unmount } = renderHook(() => useRealtimeChannel({ name: "test", createChannel }));

    // Unmount without ever triggering CHANNEL_ERROR → timerRef.current is null
    // → cleanup if (timerRef.current) is FALSE → arm1 covered
    unmount();

    // Verify no errors
    expect(mockRemoveChannel).toHaveBeenCalledTimes(1);
  });
});
