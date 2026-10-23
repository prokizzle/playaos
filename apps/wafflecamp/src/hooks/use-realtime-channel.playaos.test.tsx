import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { PlayaosBackendProvider } from "@/lib/playaos/backend-context";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => {
    throw new Error("Legacy factory reached");
  },
}));

import { useRealtimeChannel } from "./use-realtime-channel";

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  refresh.mockReset();
});
it("refreshes real server data without creating a legacy channel", () => {
  vi.useFakeTimers();
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  const createChannel = vi.fn();
  const { unmount } = renderHook(() => useRealtimeChannel({ name: "application", createChannel }), {
    wrapper: ({ children }) => <PlayaosBackendProvider backend="playaos">{children}</PlayaosBackendProvider>,
  });
  act(() => vi.advanceTimersByTime(15000));
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(createChannel).not.toHaveBeenCalled();
  unmount();
  act(() => vi.advanceTimersByTime(15000));
  expect(refresh).toHaveBeenCalledTimes(1);
});
