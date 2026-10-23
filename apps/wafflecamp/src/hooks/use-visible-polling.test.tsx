import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useVisiblePolling } from "./use-visible-polling";

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});
it("polls every 15 seconds, stops hidden, refreshes on return/focus/reconnect/writes and cleans up", () => {
  const refresh = vi.fn();
  const { unmount } = renderHook(() => useVisiblePolling(refresh, true));
  act(() => vi.advanceTimersByTime(14999));
  expect(refresh).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(refresh).toHaveBeenCalledTimes(1);
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  act(() => vi.advanceTimersByTime(45000));
  expect(refresh).toHaveBeenCalledTimes(1);
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  act(() => window.dispatchEvent(new Event("focus")));
  act(() => window.dispatchEvent(new Event("online")));
  act(() => window.dispatchEvent(new Event("playaos:write")));
  expect(refresh).toHaveBeenCalledTimes(5);
  unmount();
  act(() => {
    vi.advanceTimersByTime(30000);
    window.dispatchEvent(new Event("online"));
  });
  expect(refresh).toHaveBeenCalledTimes(5);
});
it("does not poll a legacy surface", () => {
  const refresh = vi.fn();
  const { unmount } = renderHook(() => useVisiblePolling(refresh, false));
  act(() => {
    vi.advanceTimersByTime(30000);
    window.dispatchEvent(new Event("focus"));
  });
  expect(refresh).not.toHaveBeenCalled();
  unmount();
});
